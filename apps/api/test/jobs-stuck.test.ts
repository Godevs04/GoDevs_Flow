/** Exports whose server stopped: they end with a reason, give their place back, can be started again, and nobody spoils the work of another. */
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Request } from 'express';
import { afterAll, afterEach, beforeAll, expect, inject, it, vi } from 'vitest';
import { db, rawExecute, Prisma } from '../src/db/client';
import type * as Queue from '../src/lib/jobs/queue';
import { drainJobs, enqueue, listSchedules, setRetryBackoffScale } from '../src/lib/jobs/queue';
import { runWithTenant } from '../src/lib/tenant-context';
import { LocalDiskStorage, useStorage } from '../src/modules/documents/storage';
import { registerCoreSchedules } from '../src/modules/jobs/schedules';
import { DEAD_MESSAGE, defineTrackedJob, failDeadRuns, startTrackedJob, type TrackedJobContext, type TrackedJobOutput } from '../src/modules/jobs/runs.service';
import { api, auth, businessOrg, registerOrg, testDb, useDatabase } from './helpers';

const queue = vi.hoisted(() => ({ broken: false }));
vi.mock('../src/lib/jobs/queue', async (original) => {
  const real = await original<typeof Queue>();
  return { ...real, enqueue: (...a: Parameters<typeof real.enqueue>) => (queue.broken ? Promise.reject(new Error('Redis is away')) : real.enqueue(...a)) };
});
useDatabase();

type O = { orgId: string; token: string; session: { user: { id: unknown } } };
const V = '/api/v1';
const MIN = 60_000;
let dir = '';
const files = () => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'gdf-stuck-')); useStorage(new LocalDiskStorage(dir)); setRetryBackoffScale(0.001); });
afterEach(() => { queue.broken = false; vi.useRealTimers(); });
afterAll(() => { useStorage(null); setRetryBackoffScale(1); rmSync(dir, { recursive: true, force: true }); });

/** An export the test holds in its hand. */
const work: { begun: (() => void)[]; go: ((o: TrackedJobOutput | Error) => void)[]; ctx: TrackedJobContext[] } = { begun: [], go: [], ctx: [] };
defineTrackedJob<{ n?: number }>('test.held', {
  parse: (raw) => raw as { n?: number }, permissions: () => [], label: () => 'Held',
  run: (_i, ctx) => new Promise((yes, no) => { work.ctx.push(ctx); work.go.push((o) => (o instanceof Error ? no(o) : yes(o))); work.begun.shift()?.(); }),
});
const file = (text: string): TrackedJobOutput => ({ summary: text, rows: 1, file: { filename: 'a.csv', contentType: 'text/csv', data: Buffer.from(text) } });
const begin = async (o: O, id: string) => { const b = new Promise<void>((r) => work.begun.push(r)); await enqueue('job.run', { organizationId: o.orgId, runId: id }); await b; return { ctx: work.ctx.shift()!, end: work.go.shift()! }; };

const row = (o: O, id: string) => runWithTenant({ organizationId: o.orgId }, () => db().jobRun.findUniqueOrThrow({ where: { id } }));
/** A run whose last sign of life is `minutes` old. */
const run = async (o: O, status: 'queued' | 'running' | 'succeeded', minutes: number, x: { type?: string; input?: object } = {}) => {
  const r = await runWithTenant({ organizationId: o.orgId }, () => db().jobRun.create({ data: { type: 'test.held', label: 'x', input: {}, status, attempts: status === 'queued' ? 0 : 1, startedBy: String(o.session.user.id), ...x } }));
  await age(o, r.id, minutes);
  return r.id;
};
const age = (o: O, id: string, minutes: number) => runWithTenant({ organizationId: o.orgId }, () => rawExecute(Prisma.sql`UPDATE job_runs SET "updatedAt" = now() - ${minutes} * interval '1 minute' WHERE "organizationId" = ${o.orgId}::uuid AND id = ${id}::uuid`));
const start = (o: O, body: object = { kind: 'report:item-sales' }) => api().post(`${V}/exports`).set(auth(o.token)).send(body);

it('dead exports of a person end when they look, with a reason, and give their places back', async () => {
  const o = await businessOrg() as O;
  const ids = [await run(o, 'running', 3), await run(o, 'running', 600), await run(o, 'running', 5), await run(o, 'queued', 20), await run(o, 'running', 3)];
  const r = await start(o);
  expect(r.status, JSON.stringify(r.body)).toBe(202);
  await drainJobs();
  expect((await api().get(`${V}/job-runs/${r.body.id}`).set(auth(o.token))).body.status).toBe('succeeded');
  for (const id of ids) expect(await row(o, id)).toMatchObject({ status: 'failed', error: DEAD_MESSAGE });

  const one = await run(o, 'running', 3);
  expect((await api().get(`${V}/job-runs/${one}`).set(auth(o.token))).body).toMatchObject({ status: 'failed', error: DEAD_MESSAGE });
  const two = await run(o, 'running', 3);
  expect((await api().get(`${V}/job-runs`).set(auth(o.token))).body.items.find((x: { id: string }) => x.id === two)).toMatchObject({ status: 'failed' });
});

it('the timer ends dead exports of every business, and only those', async () => {
  const [a, b] = [await businessOrg() as O, await registerOrg() as unknown as O];
  const dead = [[a, await run(a, 'running', 3)], [b, await run(b, 'running', 90)]] as const;
  const alive = [[a, await run(a, 'running', 1), 'running'], [b, await run(b, 'queued', 0), 'queued'], [a, await run(a, 'succeeded', 500), 'succeeded']] as const;
  expect(await failDeadRuns()).toBe(2);
  expect(await failDeadRuns()).toBe(0);
  for (const [o, id] of dead) expect((await row(o, id)).status).toBe('failed');
  for (const [o, id, status] of alive) expect((await row(o, id)).status).toBe(status);
  registerCoreSchedules();
  expect(listSchedules().find((s) => s.name === 'exports.end-dead')?.everyMs).toBe(5 * MIN);
});

it('an export that is being made is not taken up a second time; one whose server stopped is', async () => {
  const o = await businessOrg() as O;
  const id = await run(o, 'queued', 0);
  const first = await begin(o, id);
  await enqueue('job.run', { organizationId: o.orgId, runId: id });
  await new Promise((r) => setTimeout(r, 100));
  expect((await row(o, id)).attempts).toBe(1);
  expect(work.ctx).toHaveLength(0);
  // Its server falls silent, and a second one takes over.
  await age(o, id, 3);
  const second = await begin(o, id);
  expect((await row(o, id)).attempts).toBe(2);
  const before = files();
  // The first one wakes up late: neither its progress, nor its failure, nor its file counts.
  await first.ctx.progress(90);
  expect((await row(o, id)).progress).toBe(0);
  first.end(file('late'));
  await vi.waitFor(async () => expect(files()).toBe(before));
  expect((await row(o, id)).status).toBe('running');
  second.end(file('right'));
  await drainJobs();
  expect(await row(o, id)).toMatchObject({ status: 'succeeded', resultSummary: 'right', attempts: 2 });
  expect(files()).toBe(before + 1);
});

it.each([['a file', file('late')], ['an error', new Error('late')]])('%s that arrives after the export was ended changes nothing', async (_n, result) => {
  const o = await businessOrg() as O;
  const id = await run(o, 'queued', 0);
  const w = await begin(o, id);
  await age(o, id, 3);
  await failDeadRuns();
  const before = files();
  w.end(result);
  await drainJobs();
  expect(await row(o, id)).toMatchObject({ status: 'failed', error: DEAD_MESSAGE, fileStorageKey: null });
  expect(files()).toBe(before);
});

it('a long export signs itself, so it is never taken for dead', async () => {
  const o = await businessOrg() as O;
  const id = await run(o, 'queued', 0);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const w = await begin(o, id);
  for (let i = 0; i < 3; i++) {
    await age(o, id, 1.9);
    vi.advanceTimersByTime(20_000);
    await vi.waitFor(async () => expect(Date.now() - (await row(o, id)).updatedAt.getTime()).toBeLessThan(10_000));
  }
  expect(await failDeadRuns()).toBe(0);
  w.end(file('done'));
  await drainJobs();
  expect((await row(o, id)).status).toBe('succeeded');
  const { updatedAt } = await row(o, id);
  vi.advanceTimersByTime(60_000);
  await new Promise((r) => setTimeout(r, 50));
  expect((await row(o, id)).updatedAt).toEqual(updatedAt);
});

it('ten presses at once make one export; the limit of five holds when all come at the same moment', async () => {
  const o = await businessOrg() as O;
  const req = { auth: { organizationId: o.orgId, userId: String(o.session.user.id), userName: 'Owner' } } as unknown as Request;
  const press = (n: number) => runWithTenant({ organizationId: o.orgId }, () => startTrackedJob(req, 'test.held', { n })).then((r) => r.id, (e: Error) => e.message);
  const same = await Promise.all(Array.from({ length: 10 }, () => press(1)));
  expect(new Set(same).size).toBe(1);
  const others = await Promise.all([2, 3, 4, 5, 6, 7].map(press));
  expect(others.filter((x) => /already have 5 exports/.test(x))).toHaveLength(2);
  const rows = () => runWithTenant({ organizationId: o.orgId }, () => db().jobRun.findMany({ select: { status: true, attempts: true } }));
  expect(await rows()).toHaveLength(5);
  await vi.waitFor(() => expect(work.go).toHaveLength(5));
  for (const end of work.go.splice(0)) end(file('ready'));
  work.ctx.length = 0;
  await drainJobs();
  expect(await rows()).toEqual(Array(5).fill({ status: 'succeeded', attempts: 1 }));
  // Ready: the next press makes a new one, with what was sold since.
  const next = await press(1);
  expect(next).not.toBe(same[0]);
  await vi.waitFor(() => expect(work.go).toHaveLength(1));
  work.go.shift()!(file('new'));
  work.ctx.length = 0;
  await drainJobs();
});

it('an export that could not be queued says so at once', async () => {
  const o = await businessOrg() as O;
  queue.broken = true;
  const r = await start(o);
  expect(r.status).toBe(202);
  expect(r.body).toMatchObject({ status: 'failed', error: 'The export could not be started. Try again in a moment.' });
  queue.broken = false;
  const again = await start(o);
  await drainJobs();
  expect(again.body.id).not.toBe(r.body.id);
  expect((await row(o, again.body.id)).status).toBe('succeeded');
});

it('a server that is really killed: the export ends, and starting it again works', async () => {
  const o = await businessOrg() as O;
  const id = await run(o, 'queued', 0, { type: 'test.slow' });
  const url = new URL(inject('pgAppUrl'));
  url.pathname = `/${testDb.name}`;
  const child = spawn(process.execPath, ['--import', 'tsx', 'test/fixtures/slow-export.ts', o.orgId, id], { env: { ...process.env, DATABASE_URL: url.toString(), REDIS_URL: '' } });
  let said = '';
  child.stdout.on('data', (d: Buffer) => { said += d.toString(); });
  child.stderr.on('data', (d: Buffer) => { said += d.toString(); });
  await vi.waitFor(() => { if (!said.includes('working')) throw new Error(`not working yet: ${said.slice(0, 600)}`); }, { timeout: 25_000, interval: 100 });
  const gone = new Promise((r) => child.on('exit', (_c, signal) => r(signal)));
  child.kill('SIGKILL');
  expect(await gone).toBe('SIGKILL');
  expect(await row(o, id)).toMatchObject({ status: 'running', progress: 40 });
  // Not at once: it may only be slow. After two minutes without a sign it is over.
  expect(await failDeadRuns()).toBe(0);
  await failDeadRuns(Date.now() + 2 * MIN + 1_000);
  expect((await row(o, id)).status).toBe('failed');
  expect((await api().get(`${V}/job-runs/${id}`).set(auth(o.token))).body).toMatchObject({ status: 'failed', error: DEAD_MESSAGE });
  const again = await start(o);
  await drainJobs();
  expect((await row(o, again.body.id)).status).toBe('succeeded');
}, 40_000);

it('nobody can end or see the export of another business', async () => {
  const [a, b] = [await businessOrg() as O, await businessOrg() as O];
  const id = await run(a, 'running', 3);
  expect((await api().get(`${V}/job-runs/${id}`).set(auth(b.token))).status).toBe(404);
  await api().get(`${V}/job-runs`).set(auth(b.token));
  expect((await row(a, id)).status).toBe('running');
});
