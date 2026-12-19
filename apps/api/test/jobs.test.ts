import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clearRedisSchedules, defineJob, drainJobs, enqueue, jobsMode, listSchedules, registerSchedule, runScheduleNow, setRetryBackoffScale, startJobs, stopJobs, unregisterSchedule } from '../src/lib/jobs/queue';
import { runWithTenant } from '../src/lib/tenant-context';
import { JobRun, NightAuditRun } from '../src/models/jobs';
import { HotelReservation } from '../src/models/hotel';
import { LocalDiskStorage, useStorage } from '../src/modules/documents/storage';
import { dueNight, localTime, runScheduledNightAudits } from '../src/modules/hotel/night-audit';
import { registerCoreSchedules } from '../src/modules/jobs/schedules';
import { signJobLink } from '../src/modules/jobs/jobs.routes';
import { api, auth, businessOrg, login, PASSWORD, product, registerOrg, roleId, useDatabase } from './helpers';

useDatabase();

const V = '/api/v1';
let dir = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'gdf-jobs-'));
  useStorage(new LocalDiskStorage(dir));
  setRetryBackoffScale(0.001);
});
afterAll(() => {
  useStorage(null);
  setRetryBackoffScale(1);
  rmSync(dir, { recursive: true, force: true });
});

async function addUser(owner: string, key: string) {
  const email = `${key}-${randomUUID().slice(0, 6)}@example.test`;
  const r = await api().post(`${V}/users`).set(auth(owner)).send({ name: `User ${key}`, email, password: PASSWORD, roleIds: [await roleId(owner, key)], branchAccess: { all: true, branchIds: [] } });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return { id: r.body._id as string, token: await login(email) };
}

/** An org with one GST sale, so reports and statements have rows. */
async function orgWithSale() {
  const o = await businessOrg();
  const svc = await product(o.token, { name: 'Alignment check', kind: 'service', salePriceMinor: 11_800, taxRate: 1800, priceIncludesTax: true, trackInventory: false });
  const sale = await api().post(`${V}/sales`).set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: svc._id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 11_800 }] });
  expect(sale.status).toBe(201);
  return { ...o, invoiceNumber: sale.body.number as string };
}

async function runExport(token: string, body: Record<string, unknown>) {
  const start = await api().post(`${V}/exports`).set(auth(token)).send(body);
  expect(start.status, JSON.stringify(start.body)).toBe(202);
  expect(['queued', 'running', 'succeeded']).toContain(start.body.status);
  await drainJobs();
  const run = await api().get(`${V}/job-runs/${start.body._id}`).set(auth(token));
  expect(run.status).toBe(200);
  return run.body as { _id: string; status: string; progress: number; summary: string; rows: number; file: { filename: string; sizeBytes: number; expired: boolean } | null; error: string | null; label: string };
}

async function download(token: string, id: string) {
  const link = await api().post(`${V}/job-runs/${id}/link`).set(auth(token)).send({});
  expect(link.status, JSON.stringify(link.body)).toBe(200);
  expect(link.body.url).toMatch(/^\/api\/v1\/job-files\//);
  const file = await api().get(link.body.url).buffer(true).parse((res, cb) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  return { link: link.body.url as string, res: file, text: (file.body as Buffer).toString('utf8') };
}

describe('job queue (in-process mode)', () => {
  it('runs jobs outside the request context and retries with backoff until the final attempt', async () => {
    expect(jobsMode()).toBe('in-process');
    const seen: number[] = [];
    defineJob<{ failTimes: number }>('test.flaky', async (data, ctx) => {
      seen.push(ctx.attempt);
      if (ctx.attempt <= data.failTimes) throw new Error(`boom ${ctx.attempt}`);
    }, { attempts: 3, backoffMs: 10 });
    await enqueue('test.flaky', { failTimes: 2 });
    await drainJobs();
    expect(seen).toEqual([1, 2, 3]);

    seen.length = 0;
    const finals: boolean[] = [];
    defineJob<null>('test.always-fails', async (_d, ctx) => {
      seen.push(ctx.attempt);
      finals.push(ctx.isFinal);
      throw new Error('nope');
    }, { attempts: 2, backoffMs: 10 });
    await enqueue('test.always-fails', null);
    await drainJobs();
    expect(seen).toEqual([1, 2]);
    expect(finals).toEqual([false, true]);

    // a job queued from inside a tenant never inherits that tenant
    let tenantSeen: unknown = 'unset';
    const { currentTenant } = await import('../src/lib/tenant-context');
    defineJob<null>('test.context', async () => { tenantSeen = currentTenant(); });
    await runWithTenant({ organizationId: new mongoose.Types.ObjectId() }, () => enqueue('test.context', null));
    await drainJobs();
    expect(tenantSeen).toBeUndefined();

    await expect(enqueue('test.unknown', {})).rejects.toThrow(/Unknown job/);
  });

  it('exposes registerSchedule as a hook point, validates it, and never overlaps a tick', async () => {
    expect(() => registerSchedule('Bad Name', 60_000, async () => undefined)).toThrow();
    expect(() => registerSchedule('too.fast', 10, async () => undefined)).toThrow();
    let release: () => void = () => undefined;
    let calls = 0;
    registerSchedule('test.renewals', 60_000, () => { calls++; return new Promise<void>((r) => { release = r; }); });
    expect(listSchedules().map((s) => s.name)).toContain('test.renewals');
    const first = runScheduleNow('test.renewals');
    expect(await runScheduleNow('test.renewals')).toEqual({ skipped: true });
    release();
    expect(await first).toMatchObject({ skipped: false });
    expect(calls).toBe(1);

    registerCoreSchedules();
    const names = listSchedules().map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['workflow.escalations', 'hotel.night-audit', 'ecommerce.release-holds', 'saas.renewals']));
    expect(await runScheduleNow('workflow.escalations')).toMatchObject({ skipped: false, result: 0 });
  });
});

describe('health', () => {
  it('reports Mongo and Redis status', async () => {
    const res = await api().get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', mongo: 'up', redis: 'not_configured', jobs: 'in-process' });
  });
});

describe('background exports', () => {
  it('exports a report as a job, polls it, and downloads the CSV through a short-lived signed link', async () => {
    const o = await orgWithSale();
    const run = await runExport(o.token, { kind: 'report:sales-register', params: { from: '2000-01-01', to: '2099-12-31' } });
    expect(run).toMatchObject({ status: 'succeeded', progress: 100, rows: 1, summary: '1 row', error: null });
    expect(run.label).toContain('Sales register');
    expect(run.file).toMatchObject({ filename: 'sales-register-2000-01-01_to_2099-12-31.csv', expired: false });
    expect(JSON.stringify(run)).not.toContain('storageKey');

    const { res, text, link } = await download(o.token, run._id);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('sales-register-2000-01-01_to_2099-12-31.csv');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).split('\r\n');
    expect(lines[0]).toBe('Date,Number,Type,Customer,GSTIN,Status,Taxable,CGST,SGST,IGST,Cess,Total,Due,Billed by');
    expect(lines[1]).toContain(o.invoiceNumber);
    expect(lines[1]).toContain(',100.00,9.00,9.00,0.00,0.00,118.00,');

    // tampered or foreign links are refused; downloads are audited
    expect((await api().get(link.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')))).status).toBe(404);
    const audit = await api().get(`${V}/audit-logs?q=downloaded`).set(auth(o.token));
    if (audit.status === 200) expect(JSON.stringify(audit.body)).toContain('export.downloaded');

    const mine = await api().get(`${V}/job-runs`).set(auth(o.token));
    expect(mine.body.items.map((x: { _id: string }) => x._id)).toContain(run._id);
  });

  it('builds financial statement CSVs on the server', async () => {
    const o = await orgWithSale();
    const tb = await runExport(o.token, { kind: 'statement:trial-balance', params: { to: '2099-12-31' } });
    expect(tb.status).toBe('succeeded');
    expect(tb.label).toBe('Trial balance as at 2099-12-31 (CSV)');
    const { text } = await download(o.token, tb._id);
    const rows = text.slice(1).split('\r\n');
    expect(rows[0]).toBe('Code,Account,Type,Debit,Credit');
    const total = rows.at(-1)!.split(',');
    expect(total[1]).toBe('Total');
    expect(total[3]).toBe(total[4]); // balanced books
    expect(text).toContain('118.00');

    const pl = await runExport(o.token, { kind: 'statement:profit-loss', params: { from: '2000-01-01', to: '2099-12-31' } });
    const plText = (await download(o.token, pl._id)).text;
    expect(plText).toContain('Revenue,100.00');
    const gst = await runExport(o.token, { kind: 'statement:gst', params: { from: '2000-01-01', to: '2099-12-31' } });
    const gstText = (await download(o.token, gst._id)).text;
    expect(gstText).toContain('Outward,18,Sales B2C,100.00,9.00,9.00,0.00,0.00');
    expect(gstText).toContain('Net payable,18.00');
    for (const kind of ['balance-sheet', 'cash-flow']) expect((await runExport(o.token, { kind: `statement:${kind}`, params: {} })).status).toBe('succeeded');
  });

  it('validates input and enforces permissions at start and again at run time', async () => {
    const o = await orgWithSale();
    expect((await api().post(`${V}/exports`).set(auth(o.token)).send({ kind: 'report:nope' })).status).toBe(422);
    expect((await api().post(`${V}/exports`).set(auth(o.token)).send({ kind: 'statement:gst', params: { from: '2026-05-01', to: '2026-04-01' } })).status).toBe(422);
    expect((await api().post(`${V}/exports`).set(auth(o.token)).send({ kind: 'statement:gst', params: { evil: 1 } })).status).toBe(422);

    // auditor may view reports but not export them; cashier cannot see statements at all
    const auditor = await addUser(o.token, 'auditor');
    const denied = await api().post(`${V}/exports`).set(auth(auditor.token)).send({ kind: 'report:sales-register' });
    expect(denied.status).toBe(403);
    expect(denied.body.error.details.permission).toBe('pos.report.export');
    const cashier = await addUser(o.token, 'cashier');
    expect((await api().post(`${V}/exports`).set(auth(cashier.token)).send({ kind: 'statement:trial-balance' })).status).toBe(403);

    // access lost between start and run: the run fails with a clear reason, no file is produced
    const accountant = await addUser(o.token, 'accountant');
    const orgId = new mongoose.Types.ObjectId(o.orgId);
    const runId = await runWithTenant({ organizationId: orgId }, async () => (await JobRun.create([{ type: 'export.csv', label: 'Trial balance (CSV)', input: { kind: 'statement:trial-balance', params: {} }, startedBy: new mongoose.Types.ObjectId(accountant.id), startedByName: 'Acc' }]))[0]!._id);
    expect((await api().patch(`${V}/users/${accountant.id}`).set(auth(o.token)).send({ roleIds: [await roleId(o.token, 'cashier')] })).status).toBe(200);
    await enqueue('job.run', { organizationId: o.orgId, runId: String(runId) });
    await drainJobs();
    const failed = await runWithTenant({ organizationId: orgId }, () => JobRun.findById(runId).lean());
    expect(failed).toMatchObject({ status: 'failed' });
    expect(failed!.error).toContain('no longer have permission');
    expect(failed!.result?.file?.storageKey).toBeUndefined();
  });

  it('keeps runs private to the user who started them and to their organisation', async () => {
    const o = await orgWithSale();
    const run = await runExport(o.token, { kind: 'report:item-sales' });
    expect(run.status).toBe('succeeded');
    const colleague = await addUser(o.token, 'accountant');
    expect((await api().get(`${V}/job-runs/${run._id}`).set(auth(colleague.token))).status).toBe(404);
    expect((await api().post(`${V}/job-runs/${run._id}/link`).set(auth(colleague.token)).send({})).status).toBe(404);
    expect((await api().get(`${V}/job-runs`).set(auth(colleague.token))).body.items).toHaveLength(0);

    const other = await registerOrg();
    expect((await api().get(`${V}/job-runs/${run._id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().post(`${V}/job-runs/${run._id}/link`).set(auth(other.token)).send({})).status).toBe(404);
    // a validly signed link naming another organisation finds nothing
    const forged = signJobLink({ o: other.orgId, j: run._id, u: String(other.session.user.id), e: Date.now() + 60_000 });
    expect((await api().get(`${V}/job-files/${forged}`)).status).toBe(404);
    // expired link
    const expired = signJobLink({ o: o.orgId, j: run._id, u: String(o.session.user.id), e: Date.now() - 1 });
    expect((await api().get(`${V}/job-files/${expired}`)).status).toBe(404);
    // expired result file
    await runWithTenant({ organizationId: new mongoose.Types.ObjectId(o.orgId) }, () => JobRun.updateOne({ _id: run._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } }));
    const late = await api().post(`${V}/job-runs/${run._id}/link`).set(auth(o.token)).send({});
    expect(late.status).toBe(409);
    expect((await api().get(`${V}/job-runs/${run._id}`).set(auth(o.token))).body.file.expired).toBe(true);
  });

  it('refuses a link while the job is not finished', async () => {
    const o = await registerOrg();
    const orgId = new mongoose.Types.ObjectId(o.orgId);
    const id = await runWithTenant({ organizationId: orgId }, async () => (await JobRun.create([{ type: 'export.csv', label: 'x', startedBy: new mongoose.Types.ObjectId(String(o.session.user.id)) }]))[0]!._id);
    const r = await api().post(`${V}/job-runs/${id}/link`).set(auth(o.token)).send({});
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain('not finished');
  });
});

describe('scheduled hotel night audit', () => {
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const plus = (n: number) => { const d = new Date(`${today()}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  /** A Date that is `hhmm` IST on the given day. */
  const ist = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);

  it('works out which night is due from the local schedule time', () => {
    expect(localTime(ist('2026-12-19', '23:45'))).toBe('23:45');
    expect(dueNight('23:30', ist('2026-12-19', '23:00'))).toBeNull();
    expect(dueNight('23:30', ist('2026-12-19', '23:31'))).toBe('2026-12-19');
    expect(dueNight('02:00', ist('2026-12-20', '01:59'))).toBeNull();
    expect(dueNight('02:00', ist('2026-12-20', '02:05'))).toBe('2026-12-19');
    expect(dueNight('25:00', ist('2026-12-20', '02:05'))).toBeNull();
  });

  it('posts the due night once per business date per branch, and only for enabled branches', async () => {
    const o = await businessOrg();
    const t = await api().post(`${V}/hotel/room-types`).set(auth(o.token)).send({ branchId: o.branchId, name: 'Deluxe', code: 'DLX', rateMinor: 300_000, maxOccupancy: 2, taxRate: 1200 });
    const room = await api().post(`${V}/hotel/rooms`).set(auth(o.token)).send({ branchId: o.branchId, number: '201', roomTypeId: t.body._id });
    const r = await api().post(`${V}/hotel/reservations`).set(auth(o.token)).send({ branchId: o.branchId, roomTypeId: t.body._id, roomId: room.body._id, checkIn: today(), checkOut: plus(2), adults: 1, customer: { name: 'Lakshmi N', phone: '9840011111' } });
    expect(r.status).toBe(201);
    expect((await api().post(`${V}/hotel/reservations/${r.body._id}/check-in`).set(auth(o.token)).send({ idProof: { type: 'aadhaar', number: '1234 5678 9012' } })).status).toBe(200);

    // not enabled yet: nothing happens
    const late = ist(today(), '23:59');
    expect(await runScheduledNightAudits(late)).toBe(0);

    // validation and permissions on the schedule
    expect((await api().put(`${V}/hotel/night-audit/schedule`).set(auth(o.token)).send({ branchId: o.branchId, enabled: true, localTime: '24:10' })).status).toBe(422);
    const hk = await addUser(o.token, 'housekeeping');
    expect((await api().put(`${V}/hotel/night-audit/schedule`).set(auth(hk.token)).send({ branchId: o.branchId, enabled: true, localTime: '23:30' })).status).toBe(403);
    const put = await api().put(`${V}/hotel/night-audit/schedule`).set(auth(o.token)).send({ branchId: o.branchId, enabled: true, localTime: '23:30' });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ enabled: true, localTime: '23:30' });

    // before the time: not due; after: posts tonight once, however often the scheduler ticks
    expect(await runScheduledNightAudits(ist(today(), '22:00'))).toBe(0);
    expect(await runScheduledNightAudits(late)).toBe(1);
    expect(await runScheduledNightAudits(late)).toBe(0);
    const orgId = new mongoose.Types.ObjectId(o.orgId);
    const stay = await runWithTenant({ organizationId: orgId }, () => HotelReservation.findById(r.body._id).lean());
    expect(stay!.charges.filter((c) => c.kind === 'room' && c.night === today())).toHaveLength(1);
    const runs = await runWithTenant({ organizationId: orgId }, () => NightAuditRun.find({}).lean());
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ night: today(), status: 'done', trigger: 'schedule', posted: 1, inHouse: 1, runs: 1 });

    // a manual run the same night is harmless and adds to the same record
    const manual = await api().post(`${V}/hotel/night-audit`).set(auth(o.token)).send({ branchId: o.branchId });
    expect(manual.body).toMatchObject({ night: today(), posted: 0, inHouse: 1 });
    const view = await api().get(`${V}/hotel/night-audit/schedule`).set(auth(o.token));
    expect(view.status).toBe(200);
    expect(view.body.items[0]).toMatchObject({ enabled: true, localTime: '23:30' });
    expect(view.body.runs[0]).toMatchObject({ night: today(), trigger: 'manual', runs: 2, posted: 1 });

    // another organisation sees none of it
    const other = await businessOrg();
    const ov = await api().get(`${V}/hotel/night-audit/schedule`).set(auth(other.token));
    expect(ov.body.runs).toHaveLength(0);
    expect(ov.body.items.every((i: { enabled: boolean }) => !i.enabled)).toBe(true);
    expect((await api().put(`${V}/hotel/night-audit/schedule`).set(auth(other.token)).send({ branchId: o.branchId, enabled: true, localTime: '23:30' })).status).toBe(404);
  });
});

/**
 * Optional: the same queue against a real Redis (BullMQ). Run with TEST_REDIS_URL=redis://127.0.0.1:<port>.
 */
describe.runIf(Boolean(process.env.TEST_REDIS_URL))('job queue on Redis (BullMQ)', () => {
  afterAll(async () => {
    await clearRedisSchedules();
    await stopJobs();
  });

  it('processes exports, retries and schedules through BullMQ', async () => {
    await startJobs({ redisUrl: process.env.TEST_REDIS_URL, worker: true, schedules: false });
    expect(jobsMode()).toBe('redis');
    expect((await api().get('/health')).body.jobs).toBe('redis');

    const o = await orgWithSale();
    const start = await api().post(`${V}/exports`).set(auth(o.token)).send({ kind: 'report:sales-register', params: { from: '2000-01-01', to: '2099-12-31' } });
    expect(start.status).toBe(202);
    let run = start.body as { status: string; _id: string };
    for (let i = 0; i < 100 && run.status !== 'succeeded' && run.status !== 'failed'; i++) {
      await new Promise((r) => setTimeout(r, 100));
      run = (await api().get(`${V}/job-runs/${run._id}`).set(auth(o.token))).body;
    }
    expect(run.status).toBe('succeeded');
    expect((await download(o.token, run._id)).text).toContain(o.invoiceNumber);

    const attempts: number[] = [];
    let done: () => void = () => undefined;
    const finished = new Promise<void>((r) => { done = r; });
    defineJob<null>('test.redis-flaky', async (_d, ctx) => {
      attempts.push(ctx.attempt);
      if (ctx.attempt < 3) throw new Error('transient');
      done();
    }, { attempts: 3, backoffMs: 50 });
    await enqueue('test.redis-flaky', null);
    await finished;
    expect(attempts).toEqual([1, 2, 3]);

    let ticks = 0;
    await unregisterSchedule('test.renewals'); // its earlier fn waits forever by design
    registerSchedule('test.redis-tick', 1_000, async () => { ticks++; });
    await stopJobs();
    await startJobs({ redisUrl: process.env.TEST_REDIS_URL, worker: true, schedules: true });
    await new Promise((r) => setTimeout(r, 2_600));
    expect(ticks).toBeGreaterThanOrEqual(1);
  }, 30_000);
});
