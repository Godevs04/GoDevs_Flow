/**
 * Documents: attachments on records, a library with folders, version history, soft delete and
 * short-lived signed download links.
 *
 * Access = `documents.document.<action>` AND the right to view the parent record (e.g. an invoice
 * attachment needs `pos.sale.view` and branch access to that invoice). Downloads go through an
 * HMAC-signed link that names the organisation, document, version, user and a 5-minute expiry;
 * the file route re-checks the document inside that organisation only.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import { evaluate } from '@godevsflow/shared/permissions';
import { config } from '../../config';
import { audit, clientIp } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { escapeRegex } from '../../lib/http';
import { oid, page } from '../../lib/list';
import { runWithTenant } from '../../lib/tenant-context';
import { objectId, optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { AuditLog, Organization, User } from '../../models';
import { Customer, Product, SalesInvoice, Supplier } from '../../models/business';
import { DOC_ENTITY_TYPES, DocFolder, StoredDocument } from '../../models/documents';
import { OnlineOrder } from '../../models/ecommerce';
import { Employee } from '../../models/industry';
import { Reimbursement } from '../../models/hr';
import { sniff, MAX_UPLOAD_BYTES } from './sniff';
import { newStorageKey, sha256, storage } from './storage';

export const documentsRouter = Router();
/** Public (session-less) router for signed download links; mounted before `authenticate`. */
export const documentFilesRouter = Router();

type EntityType = (typeof DOC_ENTITY_TYPES)[number];

const userBranches = (req: Request) => (req.auth!.branchAccess.all ? null : req.auth!.branchAccess.branchIds.map((b) => new Types.ObjectId(b)));
const branchOk = (req: Request, branchId?: unknown) => {
  const b = userBranches(req);
  return !b || !branchId || b.some((x) => String(x) === String(branchId));
};

/** Who may see attachments of each record type, and how the parent record is found (inside the tenant). */
const ENTITIES: Record<Exclude<EntityType, 'general'>, { permission: string; load: (id: Types.ObjectId, req: Request) => Promise<{ label: string; branchId?: unknown } | null> }> = {
  invoice: { permission: 'pos.sale.view', load: async (id) => { const x = await SalesInvoice.findById(id, { number: 1, branchId: 1 }).lean(); return x && { label: x.number, branchId: x.branchId }; } },
  supplier: { permission: 'purchasing.supplier.view', load: async (id) => { const x = await Supplier.findById(id, { name: 1 }).lean(); return x && { label: x.name }; } },
  employee: { permission: 'hrm.employee.view', load: async (id) => { const x = await Employee.findById(id, { name: 1, code: 1, branchId: 1 }).lean(); return x && { label: `${x.name} (${x.code})`, branchId: x.branchId }; } },
  product: { permission: 'catalog.product.view', load: async (id) => { const x = await Product.findById(id, { name: 1 }).lean(); return x && { label: x.name }; } },
  customer: { permission: 'crm.customer.view', load: async (id) => { const x = await Customer.findById(id, { name: 1 }).lean(); return x && { label: x.name }; } },
  online_order: { permission: 'ecommerce.order.view', load: async (id) => { const x = await OnlineOrder.findById(id, { number: 1, branchId: 1 }).lean(); return x && { label: x.number, branchId: x.branchId }; } },
  // Expense claim bills: the claimant sees their own; reviewers, approvers and HR see their branches' claims.
  reimbursement: {
    permission: 'hrm.reimbursement.create',
    load: async (id, req) => {
      const x = await Reimbursement.findById(id, { number: 1, branchId: 1, employeeUserId: 1, employeeName: 1 }).lean();
      if (!x) return null;
      const mine = x.employeeUserId && String(x.employeeUserId) === String(req.auth!.userId);
      const others = ['hrm.reimbursement.view', 'hrm.reimbursement.approve', 'hrm.reimbursement.manage'].some((p) => evaluate(req.auth!, p).allowed);
      return mine || others ? { label: `${x.number} · ${x.employeeName ?? ''}`.trim(), branchId: x.branchId } : null;
    },
  },
  project: {
    permission: 'projects.project.view',
    load: async (id) => {
      // Projects ship in another pack; attachments work once its model is registered.
      const M = mongoose.models.Project as mongoose.Model<{ name?: string; branchId?: unknown }> | undefined;
      if (!M) return null;
      const x = await M.findById(id, { name: 1, branchId: 1 }).lean();
      return x ? { label: x.name ?? 'Project', branchId: x.branchId } : null;
    },
  },
};

const canEntity = (req: Request, t: EntityType) => t === 'general' || evaluate(req.auth!, ENTITIES[t].permission).allowed;
/** Listing a whole record type (no parent named): claim bills only for people who see everyone's claims. */
const canBrowse = (req: Request, t: EntityType) => canEntity(req, t) && (t !== 'reimbursement' || ['hrm.reimbursement.view', 'hrm.reimbursement.manage'].some((p) => evaluate(req.auth!, p).allowed));

/** Throws unless the caller may see the parent record. Missing and forbidden look the same (no oracle). */
async function parentAccess(req: Request, t: EntityType, id: Types.ObjectId | null | undefined) {
  if (t === 'general') return { label: undefined, branchId: undefined };
  if (!id) throw new AppError('VALIDATION_FAILED', 'Choose the record to attach to', { fields: { entityId: 'Required' } });
  if (!canEntity(req, t)) throw new AppError('FORBIDDEN', 'You cannot view the record this document belongs to', { permission: ENTITIES[t].permission });
  const parent = await ENTITIES[t].load(id, req);
  if (!parent || !branchOk(req, parent.branchId)) throw notFound('Record');
  return parent;
}

async function loadDoc(req: Request) {
  const d = await StoredDocument.findOne({ _id: idParam(req, 'id', 'Document'), deletedAt: null }).lean();
  if (!d) throw notFound('Document');
  if (!canEntity(req, d.entityType as EntityType) || !branchOk(req, d.branchId)) throw notFound('Document');
  if (d.entityType !== 'general' && d.entityId) await parentAccess(req, d.entityType as EntityType, d.entityId as Types.ObjectId);
  return d;
}

function publicDoc(d: { _id: unknown; versions: { version: number; originalName?: string | null; mime?: string | null; sizeBytes?: number | null; uploadedByName?: string | null; at?: Date | null; sha256?: string | null }[]; [k: string]: unknown }) {
  // storage keys never leave the server
  const { versions, deletedBy, ...rest } = d;
  void deletedBy;
  return { ...rest, versions: versions.map((v) => ({ version: v.version, originalName: v.originalName, mime: v.mime, sizeBytes: v.sizeBytes, uploadedByName: v.uploadedByName, at: v.at, sha256: v.sha256 })) };
}

// ------------------------------------------------------------------ folders

/** What the caller may see in the library: record types they can view, in branches they can access. */
function visibleFilter(req: Request): Record<string, unknown> {
  const b = userBranches(req);
  return { deletedAt: null, entityType: { $in: DOC_ENTITY_TYPES.filter((t) => canEntity(req, t)) }, ...(b ? { $or: [{ branchId: null }, { branchId: { $in: b } }] } : {}) };
}

documentsRouter.get('/documents/folders', requirePermission('documents.document.view'), async (req, res) => {
  // Counts include only documents this user could open, so a folder never advertises hidden files.
  const [folders, counts] = await Promise.all([DocFolder.find({ archivedAt: null }).sort({ name: 1 }).lean(), StoredDocument.aggregate([{ $match: visibleFilter(req) }, { $group: { _id: '$folderId', n: { $sum: 1 } } }])]);
  const by = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ items: folders.map((f) => ({ ...f, count: by.get(String(f._id)) ?? 0 })), unfiled: by.get('null') ?? 0 });
});

const folderSchema = z.object({ name: z.string().trim().min(2).max(60), color: z.enum(['violet', 'sky', 'emerald', 'amber', 'rose', 'slate']).default('violet') }).strict();

documentsRouter.post('/documents/folders', requirePermission('documents.folder.manage'), async (req, res) => {
  const input = parse(folderSchema, req.body);
  try {
    const [f] = await DocFolder.create([input]);
    await audit(req, { action: 'document_folder.created', entity: 'docFolder', entityId: f!._id, summary: `Folder ${input.name} created` });
    res.status(201).json(f);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A folder with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
});

documentsRouter.patch('/documents/folders/:id', requirePermission('documents.folder.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Folder');
  const input = parse(folderSchema.extend({ archived: z.boolean().optional() }), req.body);
  const f = await DocFolder.findOneAndUpdate({ _id: id }, { $set: { name: input.name, color: input.color, archivedAt: input.archived ? new Date() : null } }, { returnDocument: 'after' }).lean().catch((e) => {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A folder with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  });
  if (!f) throw notFound('Folder');
  await audit(req, { action: 'document_folder.updated', entity: 'docFolder', entityId: id, summary: `Folder ${f.name}${input.archived ? ' archived' : ' updated'}` });
  res.json(f);
});

// ------------------------------------------------------------------ list / detail

documentsRouter.get('/documents', requirePermission('documents.document.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 200);
  const allowed = DOC_ENTITY_TYPES.filter((t) => canBrowse(req, t));
  const filter: Record<string, unknown> = { deletedAt: null, entityType: { $in: allowed } };
  const t = typeof req.query.entityType === 'string' ? req.query.entityType : '';
  if (t) {
    if (!(DOC_ENTITY_TYPES as readonly string[]).includes(t)) throw new AppError('VALIDATION_FAILED', 'Unknown record type');
    const eid = oid(req.query.entityId);
    if (eid) await parentAccess(req, t as EntityType, eid);
    else if (!canBrowse(req, t as EntityType)) throw new AppError('FORBIDDEN', 'You cannot view these records', { permission: t === 'general' ? undefined : ENTITIES[t as Exclude<EntityType, 'general'>].permission });
    filter.entityType = t;
    if (eid) filter.entityId = eid;
  }
  if (req.query.folderId === 'none') filter.folderId = null;
  else if (oid(req.query.folderId)) filter.folderId = oid(req.query.folderId);
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
  const b = userBranches(req);
  const and: Record<string, unknown>[] = [];
  if (b) and.push({ $or: [{ branchId: null }, { branchId: { $in: b } }] });
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    and.push({ $or: [{ title: re }, { entityLabel: re }, { 'versions.originalName': re }] });
  }
  if (and.length) filter.$and = and;
  const [items, total] = await Promise.all([StoredDocument.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(), StoredDocument.countDocuments(filter)]);
  res.json({ items: items.map((d) => publicDoc(d as never)), total, page: p, limit, types: allowed });
});

documentsRouter.get('/documents/:id', requirePermission('documents.document.view'), async (req, res) => {
  const d = await loadDoc(req);
  const folder = d.folderId ? await DocFolder.findById(d.folderId, { name: 1 }).lean() : null;
  res.json({ document: publicDoc(d as never), folder });
});

// ------------------------------------------------------------------ upload

/** Raw-body upload (the file is the request body); the declared type is the Content-Type header. */
function rawUpload(req: Request, res: Response, next: NextFunction) {
  express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES })(req, res, (err?: unknown) => {
    if (err) {
      const e = err as { type?: string };
      return next(new AppError('VALIDATION_FAILED', e.type === 'entity.too.large' ? `Files can be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB` : 'Could not read the upload'));
    }
    next();
  });
}

function fileFromRequest(req: Request) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new AppError('VALIDATION_FAILED', 'Choose a file to upload');
  let raw: string;
  try {
    raw = decodeURIComponent(req.get('x-file-name') ?? '');
  } catch {
    raw = '';
  }
  // Drop control characters and path separators from the client-supplied name.
  const name = [...raw].filter((ch) => ch.charCodeAt(0) > 0x1f && ch !== '\\' && ch !== '/').join('').trim().slice(0, 160);
  if (!name) throw new AppError('VALIDATION_FAILED', 'The file needs a name');
  const declared = (req.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  const kind = sniff(req.body as Buffer, declared, name);
  return { data: req.body as Buffer, name, mime: kind.mime };
}

async function storeVersion(req: Request, file: { data: Buffer; name: string; mime: string }, version: number) {
  const key = newStorageKey(String(req.auth!.organizationId));
  await storage().put(key, file.data);
  return { version, storageKey: key, originalName: file.name, mime: file.mime, sizeBytes: file.data.length, sha256: sha256(file.data), uploadedBy: req.auth!.userId, uploadedByName: req.auth!.userName, at: new Date() };
}

const uploadMeta = z.object({
  entityType: z.enum(DOC_ENTITY_TYPES).default('general'), entityId: objectId.optional(), folderId: objectId.optional(),
  title: optStr(140), note: optStr(500),
});

documentsRouter.post('/documents', requirePermission('documents.document.create'), rawUpload, async (req, res) => {
  const meta = parse(uploadMeta, req.query);
  const entityId = meta.entityId ? new Types.ObjectId(meta.entityId) : undefined;
  const parent = await parentAccess(req, meta.entityType, entityId);
  if (meta.folderId && !(await DocFolder.exists({ _id: meta.folderId, archivedAt: null }))) throw new AppError('VALIDATION_FAILED', 'Choose a folder', { fields: { folderId: 'Not found' } });
  const file = fileFromRequest(req);
  const v = await storeVersion(req, file, 1);
  const [d] = await StoredDocument.create([{
    title: meta.title ?? file.name.replace(/\.[^.]+$/, ''), folderId: meta.folderId, entityType: meta.entityType, entityId, entityLabel: parent.label, branchId: parent.branchId ?? undefined,
    note: meta.note, currentVersion: 1, versions: [v], createdBy: req.auth!.userId,
  }]);
  await audit(req, { action: 'document.uploaded', entity: 'document', entityId: d!._id, summary: `${file.name} (${Math.ceil(file.data.length / 1024)} KB) uploaded${parent.label ? ` to ${parent.label}` : ''}` });
  res.status(201).json(publicDoc(d!.toObject() as never));
});

documentsRouter.post('/documents/:id/versions', requirePermission('documents.document.edit'), rawUpload, async (req, res) => {
  const d = await loadDoc(req);
  const file = fileFromRequest(req);
  const next = (d.currentVersion ?? d.versions.length) + 1;
  const v = await storeVersion(req, file, next);
  const r = await StoredDocument.updateOne({ _id: d._id, currentVersion: d.currentVersion, deletedAt: null }, { $set: { currentVersion: next }, $push: { versions: v } });
  if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'Someone else uploaded a version just now; reload');
  await audit(req, { action: 'document.version_uploaded', entity: 'document', entityId: d._id, summary: `${d.title}: version ${next} (${file.name})` });
  res.status(201).json(publicDoc((await StoredDocument.findById(d._id).lean()) as never));
});

documentsRouter.patch('/documents/:id', requirePermission('documents.document.edit'), async (req, res) => {
  const input = parse(z.object({ title: z.string().trim().min(1).max(140), folderId: objectId.nullable().optional(), note: optStr(500) }).strict(), req.body);
  const d = await loadDoc(req);
  if (input.folderId && !(await DocFolder.exists({ _id: input.folderId, archivedAt: null }))) throw new AppError('VALIDATION_FAILED', 'Choose a folder', { fields: { folderId: 'Not found' } });
  await StoredDocument.updateOne({ _id: d._id }, { $set: { title: input.title, note: input.note, ...(input.folderId !== undefined ? { folderId: input.folderId } : {}) } });
  await audit(req, { action: 'document.updated', entity: 'document', entityId: d._id, summary: `${input.title} details updated` });
  res.json(publicDoc((await StoredDocument.findById(d._id).lean()) as never));
});

/** Soft delete: the record disappears from every list; the file is kept for retention and audit. */
documentsRouter.delete('/documents/:id', requirePermission('documents.document.delete'), async (req, res) => {
  const d = await loadDoc(req);
  await StoredDocument.updateOne({ _id: d._id, deletedAt: null }, { $set: { deletedAt: new Date(), deletedBy: req.auth!.userId } });
  await audit(req, { action: 'document.deleted', entity: 'document', entityId: d._id, summary: `${d.title} deleted${d.entityLabel ? ` from ${d.entityLabel}` : ''}` });
  res.status(204).end();
});

// ------------------------------------------------------------------ signed download links

const LINK_TTL_MS = 5 * 60_000;
const linkKey = createHmac('sha256', config.jwtSecret).update('godevsflow:document-download:v1').digest();

interface LinkClaims { o: string; d: string; v: number; u: string; e: number }

export function signLink(c: LinkClaims) {
  const body = Buffer.from(JSON.stringify(c)).toString('base64url');
  const sig = createHmac('sha256', linkKey).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyLink(token: string): LinkClaims | null {
  if (token.length > 600 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [body, sig] = token.split('.') as [string, string];
  const want = createHmac('sha256', linkKey).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as LinkClaims;
    if (typeof c.e !== 'number' || c.e < Date.now()) return null;
    if (![c.o, c.d, c.u].every((x) => typeof x === 'string' && /^[a-f0-9]{24}$/.test(x)) || !Number.isInteger(c.v)) return null;
    return c;
  } catch {
    return null;
  }
}

documentsRouter.post('/documents/:id/link', requirePermission('documents.document.view'), async (req, res) => {
  const { version } = parse(z.object({ version: z.number().int().min(1).optional() }).strict(), req.body ?? {});
  const d = await loadDoc(req);
  const v = version ?? d.currentVersion;
  if (!d.versions.some((x) => x.version === v)) throw notFound('Version');
  const e = Date.now() + LINK_TTL_MS;
  const token = signLink({ o: String(req.auth!.organizationId), d: String(d._id), v, u: String(req.auth!.userId), e });
  res.json({ url: `/api/v1/files/${token}`, expiresAt: new Date(e) });
});

documentFilesRouter.get('/files/:token', async (req, res) => {
  const c = verifyLink(String(req.params.token));
  if (!c) throw new AppError('NOT_FOUND', 'This download link is invalid or has expired');
  const organizationId = new Types.ObjectId(c.o);
  const org = await Organization.findById(organizationId, { status: 1 }).lean();
  if (!org || org.status !== 'active') throw new AppError('NOT_FOUND', 'This download link is invalid or has expired');
  await runWithTenant({ organizationId }, async () => {
    const d = await StoredDocument.findOne({ _id: new Types.ObjectId(c.d), deletedAt: null }).lean();
    const v = d?.versions.find((x) => x.version === c.v);
    const user = await User.findById(c.u, { name: 1, status: 1 }).lean();
    if (!d || !v || !user || user.status !== 'active') throw new AppError('NOT_FOUND', 'This download link is invalid or has expired');
    const stream = await storage().open(v.storageKey);
    await AuditLog.create([{ actorType: 'user', actorId: user._id, actorName: user.name, action: 'document.downloaded', entity: 'document', entityId: String(d._id), summary: `${d.title} v${v.version} downloaded`, ip: clientIp(req), requestId: req.id as string | undefined }]);
    const safeName = (v.originalName ?? 'document').replace(/[^\w.\- ]+/g, '_');
    res.setHeader('Content-Type', v.mime ?? 'application/octet-stream');
    res.setHeader('Content-Length', String(v.sizeBytes ?? ''));
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(v.originalName ?? 'document')}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    await new Promise<void>((resolveP, reject) => {
      stream.on('error', reject);
      res.on('finish', () => resolveP());
      res.on('close', () => resolveP());
      stream.pipe(res);
    });
  });
});
