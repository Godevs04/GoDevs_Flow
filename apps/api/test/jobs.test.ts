import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Queue } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { afterCommit } from '../src/lib/after-commit';
import { clearRedisSchedules, defineJob, drainJobs, enqueue, jobsMode, listSchedules, queueCounts, registerSchedule, runScheduleNow, setRetryBackoffScale, startJobs, stopJobs, unregisterSchedule } from '../src/lib/jobs/queue';
import { runWithTenant } from '../src/lib/tenant-context';
import { db } from '../src/db/client';
import { PermanentDeliveryError, setDeliveryAdapter } from '../src/modules/customization/delivery.adapters';
import { sendSystemMail } from '../src/modules/platform/system-mail';
import { LocalDiskStorage, storage, useStorage } from '../src/modules/documents/storage';
import { dueNight, localTime, runScheduledNightAudits } from '../src/modules/hotel/night-audit';
import { registerCoreSchedules } from '../src/modules/jobs/schedules';
import { signJobLink } from '../src/modules/jobs/jobs.routes';
import { clearExpiredFiles } from '../src/modules/jobs/runs.service';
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

it('an hourly job also runs on a server that sleeps or restarts within the hour, and then keeps its rhythm', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  try {
    let runs = 0;
    registerSchedule('test.hourly', 60 * 60_000, () => Promise.resolve(runs++));
    await startJobs({ redisUrl: '', schedules: true });
    await vi.advanceTimersByTimeAsync(59_000);
    expect(runs).toBe(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(runs).toBe(1);
    await vi.advanceTimersByTimeAsync(59 * 60_000);
    expect(runs).toBe(1);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(runs).toBe(2);
    await stopJobs();
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    expect(runs).toBe(2);
  } finally {
    vi.useRealTimers();
    await unregisterSchedule('test.hourly');
  }
});

async function addUser(owner: string, key: string) {
  const email = `${key}-${randomUUID().slice(0, 6)}@example.test`;
  const r = await api().post(`${V}/users`).set(auth(owner)).send({ name: `User ${key}`, email, password: PASSWORD, roleIds: [await roleId(owner, key)], branchAccess: { all: true, branchIds: [] } });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return { id: r.body.id as string, token: await login(email) };
}

/** An org with one GST sale, so reports and statements have rows. */
async function orgWithSale() {
  const o = await businessOrg();
  const svc = await product(o.token, { name: 'Alignment check', kind: 'service', salePriceMinor: 11_800, taxRate: 1800, priceIncludesTax: true, trackInventory: false });
  const sale = await api().post(`${V}/sales`).set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: svc.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 11_800 }] });
  expect(sale.status).toBe(201);
  return { ...o, invoiceNumber: sale.body.number as string };
}

async function runExport(token: string, body: Record<string, unknown>) {
  const start = await api().post(`${V}/exports`).set(auth(token)).send(body);
  expect(start.status, JSON.stringify(start.body)).toBe(202);
  expect(['queued', 'running', 'succeeded']).toContain(start.body.status);
  await drainJobs();
  const run = await api().get(`${V}/job-runs/${start.body.id}`).set(auth(token));
  expect(run.status).toBe(200);
  return run.body as { id: string; status: string; progress: number; summary: string; rows: number; file: { filename: string; sizeBytes: number; expired: boolean } | null; error: string | null; label: string };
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
    await runWithTenant({ organizationId: randomUUID() }, () => enqueue('test.context', null));
    await drainJobs();
    expect(tenantSeen).toBeUndefined();

    await expect(enqueue('test.unknown', {})).rejects.toThrow(/Unknown job/);
  });

  it('waiting for the jobs includes one that slow work after an answer is still about to queue', async () => {
    let ran = false;
    defineJob<null>('test.late', async () => { ran = true; });
    afterCommit(async () => { await new Promise((r) => setTimeout(r, 200)); await enqueue('test.late', null); });
    await drainJobs();
    expect(ran).toBe(true);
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
  it('reports database and Redis status', async () => {
    const res = await api().get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', database: 'up', redis: 'not_configured', jobs: 'in-process' });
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

    const { res, text, link } = await download(o.token, run.id);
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
    // Not the last character: its lowest bits are padding, so changing it can leave the signature the same.
    expect((await api().get(link.replace(/.(?=.{5}$)/, (c) => (c === 'A' ? 'B' : 'A')))).status).toBe(404);
    const audit = await api().get(`${V}/audit-logs?q=downloaded`).set(auth(o.token));
    if (audit.status === 200) expect(JSON.stringify(audit.body)).toContain('export.downloaded');

    const mine = await api().get(`${V}/job-runs`).set(auth(o.token));
    expect(mine.body.items.map((x: { id: string }) => x.id)).toContain(run.id);
  });

  it('builds financial statement CSVs on the server', async () => {
    const o = await orgWithSale();
    const tb = await runExport(o.token, { kind: 'statement:trial-balance', params: { to: '2099-12-31' } });
    expect(tb.status).toBe('succeeded');
    expect(tb.label).toBe('Trial balance as at 2099-12-31 (CSV)');
    const { text } = await download(o.token, tb.id);
    const rows = text.slice(1).split('\r\n');
    expect(rows[0]).toBe('Code,Account,Type,Debit,Credit');
    const total = rows.at(-1)!.split(',');
    expect(total[1]).toBe('Total');
    expect(total[3]).toBe(total[4]); // balanced books
    expect(text).toContain('118.00');

    const pl = await runExport(o.token, { kind: 'statement:profit-loss', params: { from: '2000-01-01', to: '2099-12-31' } });
    const plText = (await download(o.token, pl.id)).text;
    expect(plText).toContain('Revenue,100.00');
    const gst = await runExport(o.token, { kind: 'statement:gst', params: { from: '2000-01-01', to: '2099-12-31' } });
    const gstText = (await download(o.token, gst.id)).text;
    expect(gstText).toContain('Outward,18,Sales B2C,100.00,9.00,9.00,0.00,0.00');
    expect(gstText).toContain('GST on purchases (not checked with GSTR-2B),0.00');
    expect(gstText).toContain('Estimated GST to pay,18.00');
    expect(gstText).not.toMatch(/input tax credit/i);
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
    const orgId = o.orgId;
    const runId = await runWithTenant({ organizationId: orgId }, async () => (await db().jobRun.create({ data: { type: 'export.csv', label: 'Trial balance (CSV)', input: { kind: 'statement:trial-balance', params: {} }, startedBy: accountant.id, startedByName: 'Acc' } })).id);
    expect((await api().patch(`${V}/users/${accountant.id}`).set(auth(o.token)).send({ roleIds: [await roleId(o.token, 'cashier')] })).status).toBe(200);
    await enqueue('job.run', { organizationId: o.orgId, runId });
    await drainJobs();
    const failed = await runWithTenant({ organizationId: orgId }, () => db().jobRun.findUnique({ where: { id: runId } }));
    expect(failed).toMatchObject({ status: 'failed' });
    expect(failed!.error).toContain('no longer have permission');
    expect(failed!.fileStorageKey).toBeNull();
  });

  it('keeps runs private to the user who started them and to their organisation', async () => {
    const o = await orgWithSale();
    const run = await runExport(o.token, { kind: 'report:item-sales' });
    expect(run.status).toBe('succeeded');
    const colleague = await addUser(o.token, 'accountant');
    expect((await api().get(`${V}/job-runs/${run.id}`).set(auth(colleague.token))).status).toBe(404);
    expect((await api().post(`${V}/job-runs/${run.id}/link`).set(auth(colleague.token)).send({})).status).toBe(404);
    expect((await api().get(`${V}/job-runs`).set(auth(colleague.token))).body.items).toHaveLength(0);

    const other = await registerOrg();
    expect((await api().get(`${V}/job-runs/${run.id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().post(`${V}/job-runs/${run.id}/link`).set(auth(other.token)).send({})).status).toBe(404);
    // a validly signed link naming another organisation finds nothing
    const forged = signJobLink({ o: other.orgId, j: run.id, u: String(other.session.user.id), e: Date.now() + 60_000 });
    expect((await api().get(`${V}/job-files/${forged}`)).status).toBe(404);
    // expired link
    const expired = signJobLink({ o: o.orgId, j: run.id, u: String(o.session.user.id), e: Date.now() - 1 });
    expect((await api().get(`${V}/job-files/${expired}`)).status).toBe(404);
    // expired result file
    await runWithTenant({ organizationId: o.orgId }, () => db().jobRun.update({ where: { id: run.id }, data: { expiresAt: new Date(Date.now() - 1000) } }));
    const late = await api().post(`${V}/job-runs/${run.id}/link`).set(auth(o.token)).send({});
    expect(late.status).toBe(409);
    expect((await api().get(`${V}/job-runs/${run.id}`).set(auth(o.token))).body.file.expired).toBe(true);
    // Its file is deleted an hour later; the record of the export stays.
    const row = () => runWithTenant({ organizationId: o.orgId }, () => db().jobRun.findUniqueOrThrow({ where: { id: run.id } }));
    const key = (await row()).fileStorageKey!;
    await clearExpiredFiles();
    expect(await storage().exists(key)).toBe(true);
    await clearExpiredFiles(new Date(Date.now() + 2 * 3_600_000));
    expect(await storage().exists(key)).toBe(false);
    expect((await row()).fileStorageKey).toBeNull();
    const again = await api().post(`${V}/job-runs/${run.id}/link`).set(auth(o.token)).send({});
    expect(again.body.error.message).toContain('expired');
  });

  it('refuses a link while the job is not finished', async () => {
    const o = await registerOrg();
    const id = await runWithTenant({ organizationId: o.orgId }, async () => (await db().jobRun.create({ data: { type: 'export.csv', label: 'x', startedBy: String(o.session.user.id) } })).id);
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
    const room = await api().post(`${V}/hotel/rooms`).set(auth(o.token)).send({ branchId: o.branchId, number: '201', roomTypeId: t.body.id });
    const r = await api().post(`${V}/hotel/reservations`).set(auth(o.token)).send({ branchId: o.branchId, roomTypeId: t.body.id, roomId: room.body.id, checkIn: today(), checkOut: plus(2), adults: 1, customer: { name: 'Lakshmi N', phone: '9840011111' } });
    expect(r.status).toBe(201);
    expect((await api().post(`${V}/hotel/reservations/${r.body.id}/check-in`).set(auth(o.token)).send({ idProof: { type: 'aadhaar', number: '1234 5678 9012' } })).status).toBe(200);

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
    // and not while there is no plan
    const plan = (status: 'cancelled' | 'trialing') => runWithTenant({ organizationId: o.orgId }, () => db().subscription.updateMany({ data: { status } }));
    await plan('cancelled');
    expect(await runScheduledNightAudits(late)).toBe(0);
    await plan('trialing');
    expect(await runScheduledNightAudits(late)).toBe(1);
    expect(await runScheduledNightAudits(late)).toBe(0);
    const orgId = o.orgId;
    const nights = await runWithTenant({ organizationId: orgId }, () => db().hotelCharge.findMany({ where: { reservationId: r.body.id, kind: 'room', night: today() } }));
    expect(nights).toHaveLength(1);
    const runs = await runWithTenant({ organizationId: orgId }, () => db().nightAuditRun.findMany());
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
    let run = start.body as { status: string; id: string };
    for (let i = 0; i < 100 && run.status !== 'succeeded' && run.status !== 'failed'; i++) {
      await new Promise((r) => setTimeout(r, 100));
      run = (await api().get(`${V}/job-runs/${run.id}`).set(auth(o.token))).body;
    }
    expect(run.status).toBe('succeeded');
    expect((await download(o.token, run.id)).text).toContain(o.invoiceNumber);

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

    // What stays in Redis afterwards: job data by default, nothing of a job that asks for it, such as a mail with a link.
    const left = async () => {
      const q = new Queue('gdf-jobs', { connection: { url: process.env.TEST_REDIS_URL } });
      try { return (await q.getJobs(['completed', 'failed'])).map((j) => j.name); } finally { await q.close(); }
    };
    const sent: string[] = [];
    setDeliveryAdapter('email', { channel: 'email', name: 'fake', configured: true, async send(to) { sent.push(to); if (to.startsWith('bad')) throw new PermanentDeliveryError('no such mailbox'); return {}; } });
    defineJob<null>('test.kept', async () => undefined);
    defineJob<null>('test.fails-unkept', async () => { throw new Error('no'); }, { removeOnFail: true });
    try {
      for (const to of ['ravi@shop.test', 'bad@shop.test']) expect(sendSystemMail(to, { template: 'reset_password', title: 'Choose a new password', link: '/reset-password#token=secret' })).toBe(true);
      await expect.poll(() => sent.length).toBe(2);
      await enqueue('test.fails-unkept', null);
      await enqueue('test.kept', null);
      await expect.poll(left).toContain('test.kept');
      await expect.poll(async () => { const c = await queueCounts(); return (c?.active ?? 0) + (c?.waiting ?? 0); }).toBe(0);
      const names = await left();
      expect(names).toContain('test.redis-flaky');
      expect(names).not.toContain('system.mail');
      expect(names).not.toContain('test.fails-unkept');
    } finally {
      setDeliveryAdapter('email', null);
    }

    let ticks = 0;
    await unregisterSchedule('test.renewals'); // its earlier fn waits forever by design
    registerSchedule('test.redis-tick', 1_000, async () => { ticks++; });
    await stopJobs();
    await startJobs({ redisUrl: process.env.TEST_REDIS_URL, worker: true, schedules: true });
    await new Promise((r) => setTimeout(r, 2_600));
    expect(ticks).toBeGreaterThanOrEqual(1);
  }, 30_000);
});
