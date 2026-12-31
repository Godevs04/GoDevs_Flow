/** Reports cover their whole period: every row, once, and totals from the database, also with more than 20,000 bills. */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { parseCsv } from '../src/lib/csv';
import { drainJobs } from '../src/lib/jobs/queue';
import { runWithTenant } from '../src/lib/tenant-context';
import { loadTenantAuth } from '../src/middleware/auth';
import { salesRegisterFile } from '../src/modules/reports/sales-register';
import { api, businessOrg, testDb, useDatabase } from './helpers';
import { get, inTenant, made, post, put, read, refused, type Json, type Org } from './pack-kit';

useDatabase();
/** With MANY_BILLS=100000 the same tests measure time and memory. */
const MANY = Number(process.env.MANY_BILLS ?? 20_500);
const PERIOD = 'from=2025-04-01&to=2026-03-31';
const FIELDS = ['taxable', 'cgst', 'sgst', 'igst', 'cess', 'total', 'balance'] as const;
let o: Org;
let want: Record<string, number>;
const admin = async <T>(fn: (c: pg.Client) => Promise<T>) => { const c = new pg.Client({ connectionString: testDb.adminUrl() }); await c.connect(); try { return await fn(c); } finally { await c.end(); } };

/** Bills straight into the database: every third shares its moment with others, some are credit notes, some void, some of another branch. */
beforeAll(async () => {
  o = await businessOrg({ name: 'Many Bills' });
  await admin(async (c) => {
    const half = '(CASE WHEN g % 11 = 0 THEN 0 ELSE 90 + g % 7 END)';
    const inter = '(CASE WHEN g % 11 = 0 THEN 180 + g % 5 ELSE 0 END)';
    const tax = `2 * ${half} + ${inter} + g % 3`;
    // Bills first: a credit note names its bill.
    for (const notes of [false, true]) await c.query(`INSERT INTO sales_invoices (id, "organizationId", number, kind, status, "voidedAt", "originalInvoiceId", date, "branchId", "warehouseId", "customerName", "interState", "taxableMinor", "cgstMinor", "sgstMinor", "igstMinor", "cessMinor", "taxMinor", "totalMinor", "balanceMinor", "subtotalMinor", "updatedAt")
      SELECT gen_random_uuid(), $1, 'M/' || g, ${notes ? `'credit_note', 'refunded', NULL, (SELECT id FROM sales_invoices WHERE "organizationId" = $1 AND number = 'M/1')` : `'invoice', (CASE WHEN g % 70 = 0 THEN 'void' WHEN g % 9 = 0 THEN 'partial' ELSE 'paid' END)::"InvoiceStatus", CASE WHEN g % 70 = 0 THEN now() END, NULL`},
        timestamptz '2025-04-01 00:00+05:30' + ((g / 3) * interval '3 minutes'), $2, $4, 'Customer ' || g % 400, g % 11 = 0, 1000 + g % 977, ${half}, ${half}, ${inter}, g % 3, ${tax}, 1000 + g % 977 + ${tax},
        CASE WHEN g % 9 = 0 AND g % 70 <> 0 ${notes ? 'AND false' : ''} THEN 500 ELSE 0 END, 1000 + g % 977, now()
      FROM generate_series(1, $3::int) g WHERE ${notes ? '' : 'NOT '}(g % 50 = 0)`, [o.orgId, o.branchId, MANY, o.warehouseId]);
    await c.query('ANALYZE sales_invoices');
    const v = (k: string) => `SUM(CASE WHEN status = 'void' THEN 0 WHEN kind = 'credit_note' THEN -"${k}Minor" ELSE "${k}Minor" END)::bigint AS ${k}`;
    const r = await c.query(`SELECT COUNT(*)::int AS count, ${['taxable', 'cgst', 'sgst', 'igst', 'cess', 'total'].map(v).join(', ')}, SUM("balanceMinor")::bigint AS balance FROM sales_invoices WHERE "organizationId" = $1`, [o.orgId]);
    want = Object.fromEntries(Object.entries(r.rows[0] as object).map(([k, x]) => [k, Number(x)]));
  });
}, 120_000);
const paise = (s: string) => Math.round(Number(s) * 100);
const checkFile = (text: string) => {
  const [head, ...rows] = parseCsv(text);
  expect(rows).toHaveLength(MANY);
  expect(new Set(rows.map((r) => r[1])).size).toBe(MANY);
  for (const [k, label] of [['taxable', 'Taxable'], ['cgst', 'CGST'], ['igst', 'IGST'], ['total', 'Total'], ['balance', 'Due']] as const) expect(rows.reduce((a, r) => a + paise(r[head!.indexOf(label)]!), 0), k).toBe(want[k]);
  const days = rows.map((r) => r[0]!);
  expect(days).toEqual([...days].sort());
};

describe('the sales register of a period with more than 20,000 bills', () => {
  it('totals and count are those of the whole period on every page', async () => {
    const at = Date.now();
    const p = await get(o.token, `/reports/sales-register?${PERIOD}&limit=200`);
    console.info(`first page: ${Date.now() - at} ms`);
    expect(p.rows).toHaveLength(200);
    expect(p.count).toBe(MANY);
    expect(p.totals).toEqual({ ...Object.fromEntries(FIELDS.map((k) => [k, want[k]])), tax: want.cgst! + want.sgst! + want.igst! + want.cess! });
    expect(p.next).toBeTruthy();
    const q = await get(o.token, `/reports/sales-register?${PERIOD}&limit=200&cursor=${encodeURIComponent(p.next)}`);
    expect(q.totals).toEqual(p.totals);
  });

  it('page after page gives every bill exactly once', async () => {
    const seen: string[] = [];
    let next: string | null = '';
    // Seven does not divide three: pages end between bills of the same moment.
    for (let size = 7; next !== null; size = 1_000) {
      const p: Json = await get(o.token, `/reports/sales-register?${PERIOD}&limit=${size}&cursor=${encodeURIComponent(next)}`);
      seen.push(...p.rows.map((r: Json) => r.number));
      next = p.next;
    }
    expect(seen).toHaveLength(MANY);
    expect(new Set(seen).size).toBe(MANY);
  });

  it('a caller that knows no pages gets 20,000 rows, the right totals, and is told', async () => {
    const p = await get(o.token, `/reports/sales-register?${PERIOD}`);
    expect(p.rows).toHaveLength(20_000);
    expect(p).toMatchObject({ truncated: true, count: MANY, totals: { taxable: want.taxable, total: want.total } });
    const e = await refused(read(o.token, `/reports/sales-register?${PERIOD}&format=csv`) as never, 409);
    expect(e.message).toMatch(/more than 20,000 bills.*Export CSV/);
  });

  it('the export has every bill, and its sums are the totals', async () => {
    const before = process.memoryUsage().rss;
    const at = Date.now();
    const run = await made(post(o.token, '/exports', { kind: 'report:sales-register', params: { from: '2025-04-01', to: '2026-03-31' } }));
    let most = before;
    const watch = setInterval(() => { most = Math.max(most, process.memoryUsage().rss); }, 50);
    await drainJobs();
    clearInterval(watch);
    console.info(`export of ${MANY}: ${Date.now() - at} ms, memory +${Math.round((most - before) / 1_048_576)} MB`);
    const r = await get(o.token, `/job-runs/${run.id}`);
    expect(r).toMatchObject({ status: 'succeeded', rows: MANY, summary: `${MANY.toLocaleString('en-IN')} rows` });
    const { url } = await made(post(o.token, `/job-runs/${run.id}/link`));
    const file = await api().get(url).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    const text = (file.body as Buffer).toString('utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text.slice(1).includes('\ufeff')).toBe(false);
    checkFile(text);
  }, 120_000);

  it('bills made while the file is written do not disturb it', async () => {
    const who = await runWithTenant({ organizationId: o.orgId }, () => loadTenantAuth(String(o.session.user.id), o.orgId));
    let made = 0;
    const f = await runWithTenant({ organizationId: o.orgId }, () => salesRegisterFile({ auth: who, query: { from: '2025-04-01', to: '2026-03-31' } }, async () => {
      if (made++) return;
      await admin((c) => c.query(`INSERT INTO sales_invoices (id, "organizationId", number, kind, status, date, "branchId", "warehouseId", "taxableMinor", "totalMinor", "updatedAt")
        SELECT $3::uuid, "organizationId", 'LATE', kind, status, '2026-03-01', "branchId", "warehouseId", 100, 100, now() FROM sales_invoices WHERE "organizationId" = $1 AND number = $2`, [o.orgId, 'M/1', randomUUID()]));
    }, 5_000));
    expect(made).toBeGreaterThan(3);
    expect(f.rows).toBe(MANY);
    checkFile(f.data.toString('utf8'));
    expect((await get(o.token, `/reports/sales-register?${PERIOD}&limit=1`)).count).toBe(MANY + 1);
    await admin((c) => c.query(`DELETE FROM sales_invoices WHERE "organizationId" = $1 AND number = 'LATE'`, [o.orgId]));
  }, 60_000);

  it('a page of nowhere is refused, and nothing of another business is counted', async () => {
    for (const c of ['x', '2026-01-01T00:00:00.000Z_1', `nonsense_${randomUUID()}`]) await refused(read(o.token, `/reports/sales-register?${PERIOD}&limit=5&cursor=${c}`) as never, 422);
    const other = await businessOrg();
    const p = await get(other.token, `/reports/sales-register?${PERIOD}&limit=5`);
    expect(p).toMatchObject({ count: 0, rows: [], next: null, totals: { total: 0 } });
  });
});

it('other reports and files have no hidden end either', async () => {
  const b = await businessOrg({ name: 'Many Items' });
  const N = 5_300;
  await admin(async (c) => {
    await c.query(`INSERT INTO products (id, "organizationId", name, sku, "salePriceMinor", "reorderLevelMilli", "updatedAt") SELECT gen_random_uuid(), $1, 'Item ' || lpad(g::text, 6, '0'), 'I' || g, 100, 5000, now() FROM generate_series(1, $2::int) g`, [b.orgId, N]);
    await c.query('ANALYZE products');
  });
  expect((await get(b.token, '/reports/reorder')).rows).toHaveLength(N);

  await made(put(b.token, '/customization/forms/visit', { data: { name: 'Visit', fields: [{ key: 'note', label: 'Note', type: 'text' }] } }) as never);
  await made(post(b.token, '/forms/visit/submissions', { values: { note: 'first' } }));
  await admin((c) => c.query(`INSERT INTO form_submissions SELECT (jsonb_populate_record(s, jsonb_build_object('id', gen_random_uuid(), 'number', 'F' || g))).* FROM form_submissions s, generate_series(1, 20500) g WHERE s."organizationId" = $1`, [b.orgId]).then(() => c.query('ANALYZE form_submissions')));
  const csv = parseCsv((await read(b.token, '/forms/visit/submissions/export')).text);
  expect(csv).toHaveLength(20_502);
  expect(new Set(csv.map((r) => r[0])).size).toBe(20_502);

  const cash = (await get(b.token, '/accounts')).items.find((a: Json) => a.code === '1000') ?? (await get(b.token, '/accounts')).items[0];
  const sales = (await get(b.token, '/accounts')).items.find((a: Json) => a.id !== cash.id && a.type === 'income');
  await made(post(b.token, '/journals', { date: '2026-01-05', memo: 'Opening', lines: [{ accountId: cash.id, debitMinor: 100 }, { accountId: sales.id, creditMinor: 100 }] }));
  await admin(async (c) => {
    await c.query(`CREATE TEMP TABLE e AS SELECT j.*, gen_random_uuid() AS nid, g FROM journal_entries j, generate_series(1, 2600) g WHERE j."organizationId" = $1 AND j.memo = 'Opening'`, [b.orgId]);
    await c.query(`INSERT INTO journal_entries SELECT (jsonb_populate_record(j, jsonb_build_object('id', e.nid, 'number', 'X' || e.g))).* FROM e JOIN journal_entries j ON j.id = e.id`);
    await c.query(`INSERT INTO journal_lines SELECT (jsonb_populate_record(l, jsonb_build_object('id', gen_random_uuid(), 'entryId', e.nid))).* FROM e JOIN journal_lines l ON l."entryId" = e.id`);
    // Without this the database plans for a nearly empty table, and the ledger takes several hundred times as long.
    await c.query('ANALYZE journal_entries, journal_lines');
  });
  const p = `/accounts/${cash.id}/ledger?from=2026-01-01&to=2026-01-31`;
  expect(await get(b.token, p).then((r) => [r.lines.length, r.totalLines, r.closingMinor])).toEqual([2_000, 2_601, 260_100]);
  const all = await get(b.token, `${p}&limit=50000`);
  expect([all.lines.length, all.lines.at(-1).balance]).toEqual([2_601, 260_100]);
}, 120_000);

it('the register of a small shop reads as before', async () => {
  const s = await businessOrg();
  const n = await inTenant(s, () => db().salesInvoice.count());
  const p = await get(s.token, '/reports/sales-register');
  expect(p).toMatchObject({ count: n, truncated: false, totals: { taxable: 0, tax: 0, total: 0 } });
});
