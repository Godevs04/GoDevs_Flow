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
 * other organisations can never see it (tenant-scoped model). The signed link names organisation,
 * run and user and is re-checked against the database on download.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { config } from '../../config';
import { clientIp } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { runWithTenant } from '../../lib/tenant-context';
import { AuditLog, Organization, User } from '../../models';
import { JobRun } from '../../models/jobs';
import { storage } from '../documents/storage';
import { exportInputSchema } from './exports';
import { publicRun, startTrackedJob } from './runs.service';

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
  const items = await JobRun.find({ startedBy: req.auth!.userId, ...(type ? { type } : {}) }).sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ items: items.map(publicRun) });
});

async function myRun(req: Request) {
  const run = await JobRun.findOne({ _id: idParam(req, 'id', 'Job'), startedBy: req.auth!.userId }).lean();
  if (!run) throw notFound('Job');
  return run;
}

jobsRouter.get('/job-runs/:id', async (req, res) => {
  res.json(publicRun(await myRun(req)));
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
    if (![c.o, c.j, c.u].every((x) => typeof x === 'string' && /^[a-f0-9]{24}$/.test(x))) return null;
    return c;
  } catch {
    return null;
  }
}

jobsRouter.post('/job-runs/:id/link', async (req, res) => {
  parse(z.object({}).strict(), req.body ?? {});
  const run = await myRun(req);
  if (run.status !== 'succeeded' || !run.result?.file?.storageKey) throw new AppError('INVALID_STATE', run.status === 'failed' ? 'This job failed; there is nothing to download' : 'This job has not finished yet');
  if (run.expiresAt && run.expiresAt.getTime() < Date.now()) throw new AppError('INVALID_STATE', 'This file has expired. Run the export again.');
  const e = Date.now() + LINK_TTL_MS;
  const token = signJobLink({ o: String(req.auth!.organizationId), j: String(run._id), u: String(req.auth!.userId), e });
  res.json({ url: `/api/v1/job-files/${token}`, expiresAt: new Date(e) });
});

const gone = () => new AppError('NOT_FOUND', 'This download link is invalid or has expired');

jobFilesRouter.get('/job-files/:token', async (req, res) => {
  const c = verifyJobLink(String(req.params.token));
  if (!c) throw gone();
  const organizationId = new Types.ObjectId(c.o);
  const org = await Organization.findById(organizationId, { status: 1 }).lean();
  if (!org || org.status !== 'active') throw gone();
  await runWithTenant({ organizationId }, async () => {
    const run = await JobRun.findOne({ _id: new Types.ObjectId(c.j), startedBy: new Types.ObjectId(c.u), status: 'succeeded' }).lean();
    const file = run?.result?.file;
    const user = await User.findById(c.u, { name: 1, status: 1 }).lean();
    if (!run || !file?.storageKey || !user || user.status !== 'active') throw gone();
    if (run.expiresAt && run.expiresAt.getTime() < Date.now()) throw gone();
    const stream = await storage().open(file.storageKey);
    await AuditLog.create([{ actorType: 'user', actorId: user._id, actorName: user.name, action: 'export.downloaded', entity: 'jobRun', entityId: String(run._id), summary: `${run.label} downloaded`, ip: clientIp(req), requestId: req.id as string | undefined }]);
    const name = file.filename ?? 'export.csv';
    res.setHeader('Content-Type', file.contentType ?? 'application/octet-stream');
    if (file.sizeBytes) res.setHeader('Content-Length', String(file.sizeBytes));
    res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\w.\- ]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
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
