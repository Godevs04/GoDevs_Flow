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
import { z } from 'zod';
import { evaluate } from '@godevsflow/shared/permissions';
import { config } from '../../config';
import { db, inTransaction, type Prisma } from '../../db/client';
import type { DocEntityType } from '../../generated/prisma/client';
import { audit, clientIp } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { page, searchText, uid } from '../../lib/list';
import { runWithTenant } from '../../lib/tenant-context';
import { objectId, optStr, UUID_RE } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { sniff, MAX_UPLOAD_BYTES } from './sniff';
import { newStorageKey, sha256, storage } from './storage';

export const documentsRouter = Router();
/** Public (session-less) router for signed download links; mounted before `authenticate`. */
export const documentFilesRouter = Router();

export const DOC_ENTITY_TYPES = ['general', 'invoice', 'supplier', 'employee', 'product', 'customer', 'project', 'online_order', 'reimbursement'] as const satisfies readonly DocEntityType[];
type EntityType = (typeof DOC_ENTITY_TYPES)[number];
type RecordType = Exclude<EntityType, 'general'>;

const userBranches = (req: Request) => (req.auth!.branchAccess.all ? null : [...req.auth!.branchAccess.branchIds]);
const branchOk = (req: Request, branchId?: string | null) => {
  const b = userBranches(req);
  return !b || !branchId || b.includes(branchId);
};

/** Finds the parent record inside the tenant; null when missing or not visible to the caller. */
export type ParentLoader = (id: string, req: Request) => Promise<{ label: string; branchId?: string | null } | null>;

/** Who may see attachments of each record type. */
const PERMISSION: Record<RecordType, string> = {
  invoice: 'pos.sale.view',
  supplier: 'purchasing.supplier.view',
  employee: 'hrm.employee.view',
  product: 'catalog.product.view',
  customer: 'crm.customer.view',
  online_order: 'ecommerce.order.view',
  // Expense claim bills: the claimant sees their own; reviewers, approvers and HR see their branches' claims (the loader decides).
  reimbursement: 'hrm.reimbursement.create',
  project: 'projects.project.view',
};

/**
 * How the parent record is found. The business core's records are loaded here; the packs that own the
 * other record types (HR: employee, reimbursement; e-commerce: online_order; projects: project) register
 * their loader with `registerDocumentParent`. Until one is registered, attaching to that type answers 404.
 */
const LOADERS = new Map<RecordType, ParentLoader>([
  ['invoice', async (id) => { const x = await db().salesInvoice.findUnique({ where: { id }, select: { number: true, branchId: true } }); return x && { label: x.number, branchId: x.branchId }; }],
  ['supplier', async (id) => { const x = await db().supplier.findUnique({ where: { id }, select: { name: true } }); return x && { label: x.name }; }],
  ['product', async (id) => { const x = await db().product.findUnique({ where: { id }, select: { name: true } }); return x && { label: x.name }; }],
  ['customer', async (id) => { const x = await db().customer.findUnique({ where: { id }, select: { name: true } }); return x && { label: x.name }; }],
]);

export function registerDocumentParent(type: Exclude<RecordType, 'invoice' | 'supplier' | 'product' | 'customer'>, load: ParentLoader) {
  LOADERS.set(type, load);
}

/** Number of live documents attached to each record of a type (e.g. bills per expense claim). */
export async function documentCounts(entityType: RecordType, entityIds: string[]) {
  if (!entityIds.length) return new Map<string, number>();
  const rows = await db().storedDocument.groupBy({ by: ['entityId'], where: { entityType, entityId: { in: entityIds }, deletedAt: null }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.entityId!, r._count._all]));
}

const canEntity = (req: Request, t: EntityType) => t === 'general' || evaluate(req.auth!, PERMISSION[t]).allowed;
/** Listing a whole record type (no parent named): claim bills only for people who see everyone's claims. */
const canBrowse = (req: Request, t: EntityType) => canEntity(req, t) && (t !== 'reimbursement' || ['hrm.reimbursement.view', 'hrm.reimbursement.manage'].some((p) => evaluate(req.auth!, p).allowed));

/** Throws unless the caller may see the parent record. Missing and forbidden look the same (no oracle). */
async function parentAccess(req: Request, t: EntityType, id: string | null | undefined): Promise<{ label?: string; branchId?: string | null }> {
  if (t === 'general') return { label: undefined, branchId: undefined };
  if (!id) throw new AppError('VALIDATION_FAILED', 'Choose the record to attach to', { fields: { entityId: 'Required' } });
  if (!canEntity(req, t)) throw new AppError('FORBIDDEN', 'You cannot view the record this document belongs to', { permission: PERMISSION[t] });
  const load = LOADERS.get(t);
  const parent = load ? await load(id, req) : null;
  if (!parent || !branchOk(req, parent.branchId)) throw notFound('Record');
  return parent;
}

const withVersions = { versions: { orderBy: { version: 'asc' } } } as const satisfies Prisma.StoredDocumentInclude;
type DocRow = Prisma.StoredDocumentGetPayload<{ include: typeof withVersions }>;

async function loadDoc(req: Request) {
  const d = await db().storedDocument.findFirst({ where: { id: idParam(req, 'id', 'Document'), deletedAt: null }, include: withVersions });
  if (!d) throw notFound('Document');
  if (!canEntity(req, d.entityType) || !branchOk(req, d.branchId)) throw notFound('Document');
  if (d.entityType !== 'general' && d.entityId) await parentAccess(req, d.entityType, d.entityId);
  return d;
}

function publicDoc(d: DocRow) {
  // storage keys never leave the server
  const { versions, deletedBy, ...rest } = d;
  void deletedBy;
  return { ...rest, versions: versions.map((v) => ({ version: v.version, originalName: v.originalName, mime: v.mime, sizeBytes: v.sizeBytes, uploadedByName: v.uploadedByName, at: v.at, sha256: v.sha256 })) };
}

// ------------------------------------------------------------------ folders

const branchOrNone = (b: string[]): Prisma.StoredDocumentWhereInput => ({ OR: [{ branchId: null }, { branchId: { in: b } }] });

/** What the caller may see in the library: record types they can view, in branches they can access. */
function visibleFilter(req: Request): Prisma.StoredDocumentWhereInput {
  const b = userBranches(req);
  return { deletedAt: null, entityType: { in: DOC_ENTITY_TYPES.filter((t) => canEntity(req, t)) }, ...(b ? branchOrNone(b) : {}) };
}

documentsRouter.get('/documents/folders', requirePermission('documents.document.view'), async (req, res) => {
  // Counts include only documents this user could open, so a folder never advertises hidden files.
  const [folders, counts] = await Promise.all([
    db().docFolder.findMany({ where: { archivedAt: null }, orderBy: { name: 'asc' } }),
    db().storedDocument.groupBy({ by: ['folderId'], where: visibleFilter(req), _count: { _all: true } }),
  ]);
  const by = new Map(counts.map((c) => [String(c.folderId), c._count._all]));
  res.json({ items: folders.map((f) => ({ ...f, count: by.get(f.id) ?? 0 })), unfiled: by.get('null') ?? 0 });
});

const folderSchema = z.object({ name: z.string().trim().min(2).max(60), color: z.enum(['violet', 'sky', 'emerald', 'amber', 'rose', 'slate']).default('violet') }).strict();
const folderExists = (e: unknown): never => {
  if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A folder with this name exists', { fields: { name: 'Already exists' } });
  throw e;
};

documentsRouter.post('/documents/folders', requirePermission('documents.folder.manage'), async (req, res) => {
  const input = parse(folderSchema, req.body);
  const f = await db().docFolder.create({ data: input }).catch(folderExists);
  await audit(req, { action: 'document_folder.created', entity: 'docFolder', entityId: f.id, summary: `Folder ${input.name} created` });
  res.status(201).json(f);
});

documentsRouter.patch('/documents/folders/:id', requirePermission('documents.folder.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Folder');
  const input = parse(folderSchema.extend({ archived: z.boolean().optional() }), req.body);
  const [f] = await db().docFolder.updateManyAndReturn({ where: { id }, data: { name: input.name, color: input.color, archivedAt: input.archived ? new Date() : null } }).catch(folderExists);
  if (!f) throw notFound('Folder');
  await audit(req, { action: 'document_folder.updated', entity: 'docFolder', entityId: id, summary: `Folder ${f.name}${input.archived ? ' archived' : ' updated'}` });
  res.json(f);
});

// ------------------------------------------------------------------ list / detail

documentsRouter.get('/documents', requirePermission('documents.document.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 200);
  const allowed = DOC_ENTITY_TYPES.filter((t) => canBrowse(req, t));
  const where: Prisma.StoredDocumentWhereInput = { deletedAt: null, entityType: { in: allowed } };
  const t = typeof req.query.entityType === 'string' ? req.query.entityType : '';
  if (t) {
    if (!(DOC_ENTITY_TYPES as readonly string[]).includes(t)) throw new AppError('VALIDATION_FAILED', 'Unknown record type');
    const type = t as EntityType;
    const eid = uid(req.query.entityId);
    if (eid) await parentAccess(req, type, eid);
    else if (!canBrowse(req, type)) throw new AppError('FORBIDDEN', 'You cannot view these records', { permission: type === 'general' ? undefined : PERMISSION[type] });
    where.entityType = type;
    if (eid) where.entityId = eid;
  }
  if (req.query.folderId === 'none') where.folderId = null;
  else if (uid(req.query.folderId)) where.folderId = uid(req.query.folderId);
  const q = searchText(req);
  const b = userBranches(req);
  const and: Prisma.StoredDocumentWhereInput[] = [];
  if (b) and.push(branchOrNone(b));
  if (q) {
    const has = { contains: q, mode: 'insensitive' as const };
    and.push({ OR: [{ title: has }, { entityLabel: has }, { versions: { some: { originalName: has } } }] });
  }
  if (and.length) where.AND = and;
  const [items, total] = await Promise.all([
    db().storedDocument.findMany({ where, include: withVersions, orderBy: { updatedAt: 'desc' }, skip, take: limit }),
    db().storedDocument.count({ where }),
  ]);
  res.json({ items: items.map(publicDoc), total, page: p, limit, types: allowed });
});

documentsRouter.get('/documents/:id', requirePermission('documents.document.view'), async (req, res) => {
  const d = await loadDoc(req);
  const folder = d.folderId ? await db().docFolder.findUnique({ where: { id: d.folderId }, select: { id: true, name: true } }) : null;
  res.json({ document: publicDoc(d), folder });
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
  const key = newStorageKey(req.auth!.organizationId);
  await storage().put(key, file.data);
  return { version, storageKey: key, originalName: file.name, mime: file.mime, sizeBytes: file.data.length, sha256: sha256(file.data), uploadedBy: req.auth!.userId, uploadedByName: req.auth!.userName, at: new Date() };
}

const uploadMeta = z.object({
  entityType: z.enum(DOC_ENTITY_TYPES).default('general'), entityId: objectId.optional(), folderId: objectId.optional(),
  title: optStr(140), note: optStr(500),
});

const liveFolder = async (id: string) => Boolean(await db().docFolder.findFirst({ where: { id, archivedAt: null }, select: { id: true } }));

documentsRouter.post('/documents', requirePermission('documents.document.create'), rawUpload, async (req, res) => {
  const meta = parse(uploadMeta, req.query);
  // A library document has no parent record.
  const entityId = meta.entityType === 'general' ? undefined : meta.entityId;
  const parent = await parentAccess(req, meta.entityType, entityId);
  if (meta.folderId && !(await liveFolder(meta.folderId))) throw new AppError('VALIDATION_FAILED', 'Choose a folder', { fields: { folderId: 'Not found' } });
  const file = fileFromRequest(req);
  const v = await storeVersion(req, file, 1);
  const d = await db().storedDocument.create({
    data: {
      title: meta.title ?? file.name.replace(/\.[^.]+$/, ''), folderId: meta.folderId, entityType: meta.entityType, entityId, entityLabel: parent.label, branchId: parent.branchId ?? undefined,
      note: meta.note, currentVersion: 1, createdBy: req.auth!.userId, versions: { create: [v] },
    },
    include: withVersions,
  });
  await audit(req, { action: 'document.uploaded', entity: 'document', entityId: d.id, summary: `${file.name} (${Math.ceil(file.data.length / 1024)} KB) uploaded${parent.label ? ` to ${parent.label}` : ''}` });
  res.status(201).json(publicDoc(d));
});

documentsRouter.post('/documents/:id/versions', requirePermission('documents.document.edit'), rawUpload, async (req, res) => {
  const d = await loadDoc(req);
  const file = fileFromRequest(req);
  const next = d.currentVersion + 1;
  const v = await storeVersion(req, file, next);
  await inTransaction(async (tx) => {
    const r = await tx.storedDocument.updateMany({ where: { id: d.id, currentVersion: d.currentVersion, deletedAt: null }, data: { currentVersion: next } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'Someone else uploaded a version just now; reload');
    await tx.storedDocumentVersion.create({ data: { documentId: d.id, ...v } });
    await audit(req, { action: 'document.version_uploaded', entity: 'document', entityId: d.id, summary: `${d.title}: version ${next} (${file.name})` });
  });
  res.status(201).json(publicDoc((await db().storedDocument.findUnique({ where: { id: d.id }, include: withVersions }))!));
});

documentsRouter.patch('/documents/:id', requirePermission('documents.document.edit'), async (req, res) => {
  const input = parse(z.object({ title: z.string().trim().min(1).max(140), folderId: objectId.nullable().optional(), note: optStr(500) }).strict(), req.body);
  const d = await loadDoc(req);
  if (input.folderId && !(await liveFolder(input.folderId))) throw new AppError('VALIDATION_FAILED', 'Choose a folder', { fields: { folderId: 'Not found' } });
  const updated = await db().storedDocument.update({ where: { id: d.id }, data: { title: input.title, note: input.note ?? null, ...(input.folderId !== undefined ? { folderId: input.folderId } : {}) }, include: withVersions });
  await audit(req, { action: 'document.updated', entity: 'document', entityId: d.id, summary: `${input.title} details updated` });
  res.json(publicDoc(updated));
});

/** Soft delete: the record disappears from every list; the file is kept for retention and audit. */
documentsRouter.delete('/documents/:id', requirePermission('documents.document.delete'), async (req, res) => {
  const d = await loadDoc(req);
  await db().storedDocument.updateMany({ where: { id: d.id, deletedAt: null }, data: { deletedAt: new Date(), deletedBy: req.auth!.userId } });
  await audit(req, { action: 'document.deleted', entity: 'document', entityId: d.id, summary: `${d.title} deleted${d.entityLabel ? ` from ${d.entityLabel}` : ''}` });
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
    if (![c.o, c.d, c.u].every((x) => typeof x === 'string' && UUID_RE.test(x)) || !Number.isInteger(c.v)) return null;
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
  const token = signLink({ o: req.auth!.organizationId, d: d.id, v, u: req.auth!.userId, e });
  res.json({ url: `/api/v1/files/${token}`, expiresAt: new Date(e) });
});

documentFilesRouter.get('/files/:token', async (req, res) => {
  const c = verifyLink(String(req.params.token));
  if (!c) throw new AppError('NOT_FOUND', 'This download link is invalid or has expired');
  const fail = () => new AppError('NOT_FOUND', 'This download link is invalid or has expired');
  await runWithTenant({ organizationId: c.o }, async () => {
    // Organisations are row-level secured too: inside the link's tenant only that organisation is visible.
    const org = await db().organization.findUnique({ where: { id: c.o }, select: { status: true } });
    if (!org || org.status !== 'active') throw fail();
    const d = await db().storedDocument.findFirst({ where: { id: c.d, deletedAt: null }, select: { id: true, title: true, versions: { where: { version: c.v } } } });
    const v = d?.versions[0];
    const user = await db().user.findUnique({ where: { id: c.u }, select: { id: true, name: true, status: true } });
    if (!d || !v || !user || user.status !== 'active') throw fail();
    const stream = await storage().open(v.storageKey);
    await db().auditLog.create({ data: { actorType: 'user', actorId: user.id, actorName: user.name, action: 'document.downloaded', entity: 'document', entityId: d.id, summary: `${d.title} v${v.version} downloaded`, ip: clientIp(req), requestId: req.id as string | undefined } });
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
