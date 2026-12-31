/**
 * Job runs and background exports.
 *
 *   POST /exports              start a CSV export as a background job (202 + the run)
 *   GET  /job-runs             my recent runs (only ever the caller's own)
 *   GET  /job-runs/:id         one of my runs (poll for status/progress)
 *   POST /job-runs/:id/link    5-minute signed link to the result file
 *   GET  /job-files/:token     session-less download through that link (mounted before `authenticate`)
 *
 * A run belongs to the user who started it: other users of the same organisation get 404, and
 * other organisations can never see it (row-level secured table). The signed link names organisation,
 * run and user and is re-checked against the database on download.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { config } from '../../config';
import { db } from '../../db/client';
import { clientIp } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { isUuid } from '../../lib/list';
import { runWithTenant } from '../../lib/tenant-context';
import { downloadTurn, sendStream } from '../documents/download';
import { storage } from '../documents/storage';
import { exportInputSchema } from './exports';
import { failDeadRunsOf, publicRun, startTrackedJob } from './runs.service';

export const jobsRouter = Router();
/** Public (session-less) router for signed result downloads; mounted before `authenticate`. */
export const jobFilesRouter = Router();

jobsRouter.post('/exports', async (req, res) => {
  const input = parse(exportInputSchema, req.body ?? {});
  const run = await startTrackedJob(req, 'export.csv', input);
  res.status(202).json(publicRun(run));
});

jobsRouter.get('/job-runs', async (req, res) => {
  const type = typeof req.query.type === 'string' ? req.query.type.slice(0, 40) : undefined;
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
  await failDeadRunsOf(req.auth!.userId);
  const items = await db().jobRun.findMany({ where: { startedBy: req.auth!.userId, ...(type ? { type } : {}) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit });
  res.json({ items: items.map(publicRun) });
});

async function myRun(req: Request) {
  const run = await db().jobRun.findFirst({ where: { id: idParam(req, 'id', 'Job'), startedBy: req.auth!.userId } });
  if (!run) throw notFound('Job');
  return run;
}

jobsRouter.get('/job-runs/:id', async (req, res) => {
  let run = await myRun(req);
  if ((run.status === 'queued' || run.status === 'running') && (await failDeadRunsOf(req.auth!.userId))) run = await myRun(req);
  res.json(publicRun(run));
});

// ------------------------------------------------------------------ signed download links

const LINK_TTL_MS = 5 * 60_000;
const linkKey = createHmac('sha256', config.jwtSecret).update('godevsflow:job-result-download:v1').digest();

interface LinkClaims { o: string; j: string; u: string; e: number }

export function signJobLink(c: LinkClaims) {
  const body = Buffer.from(JSON.stringify(c)).toString('base64url');
  return `${body}.${createHmac('sha256', linkKey).update(body).digest('base64url')}`;
}

export function verifyJobLink(token: string): LinkClaims | null {
  if (token.length > 600 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [body, sig] = token.split('.') as [string, string];
  const want = createHmac('sha256', linkKey).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as LinkClaims;
    if (typeof c.e !== 'number' || c.e < Date.now()) return null;
    if (![c.o, c.j, c.u].every(isUuid)) return null;
    return c;
  } catch {
    return null;
  }
}

jobsRouter.post('/job-runs/:id/link', async (req, res) => {
  parse(z.object({}).strict(), req.body ?? {});
  const run = await myRun(req);
  if (run.expiresAt && run.expiresAt.getTime() < Date.now()) throw new AppError('INVALID_STATE', 'This file has expired. Run the export again.');
  if (run.status !== 'succeeded' || !run.fileStorageKey) throw new AppError('INVALID_STATE', run.status === 'failed' ? 'This job failed; there is nothing to download' : 'This job has not finished yet');
  const e = Date.now() + LINK_TTL_MS;
  const token = signJobLink({ o: req.auth!.organizationId, j: run.id, u: req.auth!.userId, e });
  res.json({ url: `/api/v1/job-files/${token}`, expiresAt: new Date(e) });
});

const gone = () => new AppError('NOT_FOUND', 'This download link is invalid or has expired');

jobFilesRouter.get('/job-files/:token', async (req, res) => {
  const c = verifyJobLink(String(req.params.token));
  if (!c) throw gone();
  // The link names the organisation; everything is read as that tenant (row-level security applies).
  await runWithTenant({ organizationId: c.o.toLowerCase() }, async () => {
    const org = await db().organization.findUnique({ where: { id: c.o.toLowerCase() }, select: { status: true } });
    if (!org || org.status !== 'active') throw gone();
    const [run, user] = await Promise.all([
      db().jobRun.findFirst({ where: { id: c.j.toLowerCase(), startedBy: c.u.toLowerCase(), status: 'succeeded' } }),
      db().user.findUnique({ where: { id: c.u.toLowerCase() }, select: { id: true, name: true, status: true } }),
    ]);
    if (!run?.fileStorageKey || !user || user.status !== 'active') throw gone();
    if (run.expiresAt && run.expiresAt.getTime() < Date.now()) throw gone();
    await downloadTurn(req, res);
    const stream = await storage().open(run.fileStorageKey);
    await db().auditLog.create({ data: { actorType: 'user', actorId: user.id, actorName: user.name, action: 'export.downloaded', entity: 'jobRun', entityId: run.id, summary: `${run.label} downloaded`, ip: clientIp(req), requestId: req.id as string | undefined } }).catch((e: unknown) => { stream.destroy(); throw e; });
    const name = run.fileName ?? 'export.csv';
    res.setHeader('Content-Type', run.fileContentType ?? 'application/octet-stream');
    if (run.fileSizeBytes) res.setHeader('Content-Length', String(run.fileSizeBytes));
    res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\w.\- ]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    await sendStream(res, stream);
  });
});
