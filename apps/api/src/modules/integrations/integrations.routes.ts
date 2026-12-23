/** Keys and webhooks, managed by the owner. Everything can still be seen and revoked when the plan no longer has them. */
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { API_SCOPE_IDS, WEBHOOK_EVENTS, type ApiScope, type WebhookEvent } from '@godevsflow/shared/entitlements';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { requireFeature } from '../../lib/entitlements';
import { AppError, conflict, notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { newId } from '../../lib/ids';
import { page } from '../../lib/list';
import { seal } from '../../lib/secret-box';
import { uuid } from '../../lib/z';
import { requireOwner } from '../../middleware/auth';
import { hashKey } from './public-api.routes';
import { urlProblem } from './webhook-send';
import { queueDelivery, secretOwner } from './webhooks.service';

export const integrationsRouter = Router();
/** A key carries data out of the business, so only its owner makes one. */
const owner = requireOwner('core.organization.configure');
const keysFeature = requireFeature('api.public_access');
const hooksFeature = requireFeature('api.webhooks');
const MAX_KEYS = 20;
const MAX_ADDRESSES = 10;

// ---- keys ----
type Key = Prisma.ApiKeyGetPayload<object>;
const keyOut = (k: Key) => ({
  id: k.id, name: k.name, prefix: k.prefix, scopes: k.scopes, branchIds: k.branchIds, createdByName: k.createdByName, createdAt: k.createdAt, expiresAt: k.expiresAt, revokedAt: k.revokedAt, lastUsedAt: k.lastUsedAt,
  status: k.revokedAt ? 'revoked' : k.expiresAt && k.expiresAt <= new Date() ? 'expired' : 'active',
});
const newKey = () => { const key = `gdf_live_${randomBytes(32).toString('base64url')}`; return { key, prefix: key.slice(0, 15), keyHash: hashKey(key) }; };
const working = () => ({ revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] });
const later = z.coerce.date().refine((d) => d > new Date(), 'Choose a day in the future');
const keySchema = z.object({
  name: z.string().trim().min(2).max(60), scopes: z.array(z.enum(API_SCOPE_IDS as [ApiScope, ...ApiScope[]])).min(1, 'Choose at least one right').transform((s) => [...new Set(s)]),
  branchIds: z.array(uuid).max(200).default([]), expiresAt: later.nullable().default(null),
});

integrationsRouter.get('/api-keys', owner, async (_req, res) => {
  res.json({ items: (await db().apiKey.findMany({ orderBy: { id: 'desc' }, take: 200 })).map(keyOut) });
});

integrationsRouter.post('/api-keys', owner, keysFeature, async (req, res) => {
  const input = parse(keySchema, req.body);
  if (input.branchIds.length && (await db().branch.count({ where: { id: { in: input.branchIds } } })) !== new Set(input.branchIds).size) throw new AppError('VALIDATION_FAILED', 'Choose branches of your business', { fields: { branchIds: 'Not found' } });
  const { key, ...stored } = newKey();
  const row = await inTransaction(async (tx) => {
    await rawQuery(Prisma.sql`SELECT id FROM organizations WHERE id = ${req.auth!.organizationId}::uuid FOR UPDATE`);
    if ((await tx.apiKey.count({ where: working() })) >= MAX_KEYS) throw conflict(`You can have ${MAX_KEYS} working keys. Revoke one you no longer use.`);
    const k = await tx.apiKey.create({ data: { ...input, ...stored, createdBy: req.auth!.userId, createdByName: req.auth!.userName } });
    await audit(req, { action: 'api_key.created', entity: 'apiKey', entityId: k.id, summary: `API key ${k.name} (${k.prefix}…) created with ${k.scopes.join(', ')}` });
    return k;
  });
  // The only time the key is sent.
  res.status(201).set('Cache-Control', 'no-store').json({ ...keyOut(row), key });
});

integrationsRouter.post('/api-keys/:id/revoke', owner, async (req, res) => {
  const id = idParam(req, 'id', 'Key');
  const [k] = await db().apiKey.updateManyAndReturn({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!k) throw notFound('Working key');
  await audit(req, { action: 'api_key.revoked', entity: 'apiKey', entityId: id, summary: `API key ${k.name} (${k.prefix}…) revoked` });
  res.json(keyOut(k));
});

/** A new key with the same rights. The old one goes on for the hours chosen, so that the other system can be changed over. */
integrationsRouter.post('/api-keys/:id/rotate', owner, keysFeature, async (req, res) => {
  const id = idParam(req, 'id', 'Key');
  const { overlapHours } = parse(z.object({ overlapHours: z.number().int().min(0).max(168).default(24) }), req.body ?? {});
  const { key, ...stored } = newKey();
  const row = await inTransaction(async (tx) => {
    await rawQuery(Prisma.sql`SELECT id FROM api_keys WHERE id = ${id}::uuid AND "organizationId" = ${req.auth!.organizationId}::uuid FOR UPDATE`);
    const old = await tx.apiKey.findFirst({ where: { id, ...working() } });
    if (!old) throw notFound('Working key');
    if (await tx.apiKey.count({ where: { replacesId: id } })) throw conflict('This key has already been replaced');
    const end = new Date(Date.now() + overlapHours * 3_600_000);
    await tx.apiKey.update({ where: { id }, data: { expiresAt: old.expiresAt && old.expiresAt < end ? old.expiresAt : end } });
    const k = await tx.apiKey.create({ data: { name: old.name, scopes: old.scopes, branchIds: old.branchIds, expiresAt: old.expiresAt, replacesId: id, ...stored, createdBy: req.auth!.userId, createdByName: req.auth!.userName } });
    await audit(req, { action: 'api_key.rotated', entity: 'apiKey', entityId: k.id, summary: `API key ${k.name} replaced: ${old.prefix}… ends ${overlapHours ? `in ${overlapHours} hours` : 'now'}, ${k.prefix}… takes over` });
    return k;
  });
  res.status(201).set('Cache-Control', 'no-store').json({ ...keyOut(row), key });
});

/** The last 30 days: each request without its contents, and the figures by day. */
integrationsRouter.get('/api-requests', owner, async (req, res) => {
  const q = parse(z.object({ keyId: uuid.optional(), errors: z.enum(['true', 'false']).optional() }), { keyId: req.query.keyId, errors: req.query.errors });
  const { limit, skip, page: p } = page(req);
  const where: Prisma.ApiRequestWhereInput = { ...(q.keyId ? { keyId: q.keyId } : {}), ...(q.errors === 'true' ? { status: { gte: 400 } } : {}) };
  const org = req.auth!.organizationId;
  const [items, total, days, names] = await Promise.all([
    db().apiRequest.findMany({ where, orderBy: { at: 'desc' }, skip, take: limit }), db().apiRequest.count({ where }),
    rawQuery<{ day: string; requests: number; errors: number; medianMs: number }>(Prisma.sql`
      SELECT to_char(at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day, count(*)::int AS requests, count(*) FILTER (WHERE status >= 400)::int AS errors,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY "durationMs")::int AS "medianMs"
      FROM api_requests WHERE "organizationId" = ${org}::uuid AND at > now() - interval '30 days' GROUP BY 1 ORDER BY 1`),
    db().apiKey.findMany({ select: { id: true, name: true } }),
  ]);
  const by = new Map(names.map((k) => [k.id, k.name]));
  res.json({ items: items.map((r) => ({ id: r.id, at: r.at, key: by.get(r.keyId) ?? null, method: r.method, route: r.route, status: r.status, durationMs: r.durationMs })), total, page: p, limit, days });
});

// ---- webhooks ----
type Endpoint = Prisma.WebhookEndpointGetPayload<object>;
const endpointOut = ({ id, url, events, status, failures, createdByName, createdAt }: Endpoint) => ({ id, url, events, status, failures, createdByName, createdAt });
const address = z.string().trim().max(500).superRefine((v, ctx) => { const message = urlProblem(v); if (message) ctx.addIssue({ code: 'custom', message }); });
const hookSchema = z.object({ url: address, events: z.array(z.enum(WEBHOOK_EVENTS as [WebhookEvent, ...WebhookEvent[]])).min(1, 'Choose at least one event').transform((e) => [...new Set(e)]) });
const newSecret = () => `whsec_${randomBytes(32).toString('base64url')}`;
const hostOf = (url: string) => new URL(url).host;

integrationsRouter.get('/webhooks', owner, async (_req, res) => {
  res.json({ items: (await db().webhookEndpoint.findMany({ orderBy: { id: 'asc' } })).map(endpointOut) });
});

integrationsRouter.post('/webhooks', owner, hooksFeature, async (req, res) => {
  const input = parse(hookSchema, req.body);
  const id = newId();
  const secret = newSecret();
  const row = await inTransaction(async (tx) => {
    await rawQuery(Prisma.sql`SELECT id FROM organizations WHERE id = ${req.auth!.organizationId}::uuid FOR UPDATE`);
    if ((await tx.webhookEndpoint.count()) >= MAX_ADDRESSES) throw conflict(`You can have ${MAX_ADDRESSES} addresses`);
    const e = await tx.webhookEndpoint.create({ data: { id, ...input, secret: seal(secret, secretOwner(id)), createdByName: req.auth!.userName } });
    await audit(req, { action: 'webhook.created', entity: 'webhook', entityId: id, summary: `Webhook to ${hostOf(e.url)} for ${e.events.length} events` });
    return e;
  });
  res.status(201).set('Cache-Control', 'no-store').json({ ...endpointOut(row), secret });
});

integrationsRouter.patch('/webhooks/:id', owner, hooksFeature, async (req, res) => {
  const id = idParam(req, 'id', 'Webhook');
  const input = parse(hookSchema.partial().extend({ status: z.enum(['active', 'paused']).optional() }), req.body);
  const [e] = await db().webhookEndpoint.updateManyAndReturn({ where: { id }, data: { ...input, ...(input.status === 'active' ? { failures: 0 } : {}) } });
  if (!e) throw notFound('Webhook');
  await audit(req, { action: 'webhook.updated', entity: 'webhook', entityId: id, summary: `Webhook to ${hostOf(e.url)} changed (${e.status}, ${e.events.length} events)` });
  res.json(endpointOut(e));
});

integrationsRouter.post('/webhooks/:id/new-secret', owner, hooksFeature, async (req, res) => {
  const id = idParam(req, 'id', 'Webhook');
  const secret = newSecret();
  const [e] = await db().webhookEndpoint.updateManyAndReturn({ where: { id }, data: { secret: seal(secret, secretOwner(id)) } });
  if (!e) throw notFound('Webhook');
  await audit(req, { action: 'webhook.secret_replaced', entity: 'webhook', entityId: id, summary: `New signing secret for the webhook to ${hostOf(e.url)}` });
  res.set('Cache-Control', 'no-store').json({ secret });
});

integrationsRouter.delete('/webhooks/:id', owner, async (req, res) => {
  const id = idParam(req, 'id', 'Webhook');
  const e = await db().webhookEndpoint.findUnique({ where: { id } });
  if (!e) throw notFound('Webhook');
  await db().webhookEndpoint.delete({ where: { id } });
  await audit(req, { action: 'webhook.removed', entity: 'webhook', entityId: id, summary: `Webhook to ${hostOf(e.url)} removed` });
  res.status(204).end();
});

integrationsRouter.get('/webhooks/:id/deliveries', owner, async (req, res) => {
  const endpointId = idParam(req, 'id', 'Webhook');
  const { limit, skip, page: p } = page(req);
  const [items, total] = await Promise.all([
    db().webhookDelivery.findMany({ where: { endpointId }, orderBy: { createdAt: 'desc' }, skip, take: limit, select: { id: true, eventId: true, event: true, payload: true, status: true, attempts: true, nextAttemptAt: true, responseStatus: true, error: true, createdAt: true, finishedAt: true } }),
    db().webhookDelivery.count({ where: { endpointId } }),
  ]);
  res.json({ items, total, page: p, limit });
});

/** Sends a finished message again, with the same event id. */
integrationsRouter.post('/webhooks/deliveries/:id/resend', owner, hooksFeature, async (req, res) => {
  const id = idParam(req, 'id', 'Message');
  await inTransaction(async (tx) => {
    const r = await tx.webhookDelivery.updateMany({ where: { id, status: { not: 'waiting' } }, data: { status: 'waiting', attempts: 0, nextAttemptAt: new Date(), finishedAt: null, error: null, responseStatus: null } });
    if (!r.count) throw notFound('Finished message');
    queueDelivery(id);
  });
  res.status(202).end();
});
