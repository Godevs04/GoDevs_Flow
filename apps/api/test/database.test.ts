/**
 * The database itself: the guarantees that hold even if application code is wrong.
 * Foreign keys (including the tenant-composite ones), row-level security, rollback, concurrent invoices and
 * stock, the balanced-journal trigger, stock reconciliation, query plans, and a backup → restore → verify drill.
 * Migration correctness: the committed migrations, replayed on an empty database, reproduce the schema exactly.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { db, inTransaction, Prisma, rawQuery } from '../src/db/client';
import { runWithTenant, withoutTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, testDb, useDatabase, openTill } from './helpers';

useDatabase();

const V = '/api/v1';
const root = join(__dirname, '..');
const pgCode = (e: unknown) => {
  // Prisma wraps driver errors; the SQLSTATE sits on the error or its cause/meta.
  const x = e as { code?: string; meta?: { code?: string; driverAdapterError?: { cause?: { originalCode?: string } } }; cause?: { code?: string } };
  return x?.meta?.driverAdapterError?.cause?.originalCode ?? x?.meta?.code ?? x?.cause?.code ?? x?.code;
};
const asTenant = <T>(orgId: string, fn: () => Promise<T>) => runWithTenant({ organizationId: orgId }, fn);

async function admin<T>(fn: (c: pg.Client) => Promise<T>, url = testDb.adminUrl()) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

const sell = (o: { token: string; branchId: string }, productId: string, qtyMilli: number, amountMinor: number, key?: string) => {
  const r = api().post(`${V}/sales`).set(auth(o.token));
  if (key) r.set('idempotency-key', key);
  return r.send({ branchId: o.branchId, lines: [{ productId, qtyMilli }], payments: [{ method: 'cash', amountMinor }] });
};

describe('referential integrity', () => {
  it('refuses a row that points at a missing parent, and a row that points at another tenant’s parent', async () => {
    const a = await businessOrg();
    const b = await businessOrg();
    const pa = await product(a.token, { name: 'FK probe', salePriceMinor: 1_000, taxRate: 0 });

    // A stock balance for a product that does not exist.
    const missing = await asTenant(a.orgId, () =>
      db().stockBalance.create({ data: { productId: '00000000-0000-7000-8000-00000000dead', warehouseId: a.warehouseId, branchId: a.branchId, qtyMilli: 1 } }).catch((e) => e),
    );
    expect(pgCode(missing)).toBe('23503');

    // Org B referencing org A's product: the composite (organizationId, productId) key makes it a missing parent too.
    const cross = await asTenant(b.orgId, () =>
      db().stockBalance.create({ data: { productId: pa.id, warehouseId: b.warehouseId, branchId: b.branchId, qtyMilli: 1 } }).catch((e) => e),
    );
    expect(pgCode(cross)).toBe('23503');

    // A parent with children cannot be deleted out from under them.
    await openingStock(a.token, a.warehouseId, [{ productId: pa.id, qtyMilli: 1_000, unitCostMinor: 500 }]);
    const del = await admin((c) => c.query('DELETE FROM products WHERE id = $1', [pa.id]).catch((e) => e));
    // PostgreSQL 18 reports a refused deletion as 23001 (restrict_violation), 17 as 23503.
    expect(['23001', '23503']).toContain((del as { code?: string }).code);
  });
});

describe('row-level security', () => {
  it('shows each tenant only its own rows and refuses writes into another tenant, even through raw SQL', async () => {
    const a = await businessOrg();
    const b = await businessOrg();
    await product(a.token, { name: 'Only in A', salePriceMinor: 1_000, taxRate: 0 });
    await product(b.token, { name: 'Only in B', salePriceMinor: 1_000, taxRate: 0 });

    // Raw SQL bypasses the code-level tenant guard; RLS alone must confine it.
    const seenByA = await asTenant(a.orgId, () => rawQuery<{ name: string; organizationId: string }>(Prisma.sql`SELECT name, "organizationId" FROM products`));
    expect(seenByA.map((r) => r.name)).toContain('Only in A');
    expect(seenByA.map((r) => r.name)).not.toContain('Only in B');
    expect(new Set(seenByA.map((r) => r.organizationId))).toEqual(new Set([a.orgId]));

    const write = await asTenant(a.orgId, () =>
      rawQuery(Prisma.sql`INSERT INTO products (id, "organizationId", name, sku, "salePriceMinor", "updatedAt") VALUES (gen_random_uuid(), ${b.orgId}::uuid, 'Smuggled', 'SMUG-1', 100, now()) RETURNING id`).catch((e) => e),
    );
    expect(pgCode(write)).toBe('42501');

    // No tenant and no bypass: the app role sees nothing at all.
    const none = await rawQuery<{ n: bigint }>(Prisma.sql`SELECT count(*)::bigint AS n FROM products`);
    expect(Number(none[0]?.n)).toBe(0);
    // An explicit, named bypass (platform jobs) sees both tenants.
    const bare = await withoutTenant('test: count across tenants', () => rawQuery<{ n: bigint }>(Prisma.sql`SELECT count(*)::bigint AS n FROM products WHERE name IN ('Only in A', 'Only in B')`));
    expect(Number(bare[0]?.n)).toBe(2);
  });
});

describe('transactions', () => {
  it('rolls back every write when a transaction fails part-way', async () => {
    const o = await businessOrg();
    const before = await asTenant(o.orgId, () => db().product.count());
    const err = await asTenant(o.orgId, () =>
      inTransaction(async (tx) => {
        await tx.product.create({ data: { name: 'Rolled back 1', sku: 'RB-1', salePriceMinor: 100 } });
        await tx.product.create({ data: { name: 'Rolled back 2', sku: 'RB-2', salePriceMinor: 100 } });
        throw new Error('boom');
      }).catch((e: Error) => e),
    );
    expect((err as Error).message).toBe('boom');
    expect(await asTenant(o.orgId, () => db().product.count())).toBe(before);
  });

  it('refuses an unbalanced journal entry at commit (deferred trigger), whatever the code does', async () => {
    const o = await businessOrg();
    // The chart of accounts is created on first posting.
    const p = await product(o.token, { name: 'Opener', salePriceMinor: 1_000, taxRate: 0 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 1_000, unitCostMinor: 500 }]);
    expect((await sell(o, p.id, 1_000, 1_000)).status).toBe(201);
    const [x, y] = await asTenant(o.orgId, () => db().account.findMany({ take: 2, orderBy: { code: 'asc' } }));
    if (!x || !y) throw new Error('chart of accounts missing');
    const accounts = [x, y] as const;
    const line = (n: number, a: typeof x, dr: number, cr: number) => ({ lineNo: n, accountId: a.id, accountCode: a.code, accountName: a.name, debitMinor: dr, creditMinor: cr });
    const unbalanced = await asTenant(o.orgId, () =>
      inTransaction((tx) =>
        tx.journalEntry.create({ data: { number: 'JV-TEST-1', date: new Date(), kind: 'manual', totalMinor: 1_000, lines: { create: [line(1, accounts[0], 1_000, 0), line(2, accounts[1], 0, 900)] } } }),
      ).catch((e) => e),
    );
    expect(String((unbalanced as Error).message ?? unbalanced)).toMatch(/balance|unbalanced|P0001/i);
    const balanced = await asTenant(o.orgId, () =>
      inTransaction((tx) =>
        tx.journalEntry.create({ data: { number: 'JV-TEST-2', date: new Date(), kind: 'manual', totalMinor: 1_000, lines: { create: [line(1, accounts[0], 1_000, 0), line(2, accounts[1], 0, 1_000)] } } }),
      ),
    );
    expect(balanced.id).toBeTruthy();
    expect(await asTenant(o.orgId, () => db().journalEntry.count({ where: { number: 'JV-TEST-1' } }))).toBe(0);
  });
});

describe('concurrency', () => {
  it('issues gapless, unique invoice numbers to 20 simultaneous sales', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Notebook', salePriceMinor: 5_000, taxRate: 0 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 100_000, unitCostMinor: 2_000 }]);
    const res = await Promise.all(Array.from({ length: 20 }, () => sell(o, p.id, 1_000, 5_000)));
    expect(res.map((r) => r.status)).toEqual(Array(20).fill(201));
    const numbers = res.map((r) => r.body.number as string);
    expect(new Set(numbers).size).toBe(20);
    const seq = numbers.map((n) => Number(/(\d+)$/.exec(n)?.[1])).sort((x, y) => x - y);
    expect((seq.at(-1) ?? 0) - (seq[0] ?? 0)).toBe(19); // no gaps
  });

  it('never sells stock it does not have when 12 checkouts race for 5 units', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Last few', salePriceMinor: 10_000, taxRate: 0 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 5_000, unitCostMinor: 4_000 }]);
    const res = await Promise.all(Array.from({ length: 12 }, () => sell(o, p.id, 1_000, 10_000)));
    const ok = res.filter((r) => r.status === 201);
    expect(ok).toHaveLength(5);
    for (const r of res.filter((x) => x.status !== 201)) expect([409, 422]).toContain(r.status);
    const bal = await asTenant(o.orgId, () => db().stockBalance.findMany({ where: { productId: p.id } }));
    expect(bal.reduce((s, b) => s + Number(b.qtyMilli), 0)).toBe(0);
  });

  it('replays an idempotent sale instead of billing twice when the same key arrives concurrently', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Idempotent', salePriceMinor: 7_000, taxRate: 0 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 10_000, unitCostMinor: 1_000 }]);
    const res = await Promise.all(Array.from({ length: 10 }, () => sell(o, p.id, 1_000, 7_000, 'same-key-1')));
    // Every submit succeeds: the first creates the bill, the rest wait for it and get the same bill back.
    for (const r of res) expect([200, 201], JSON.stringify(r.body)).toContain(r.status);
    const ids = new Set(res.map((r) => r.body.id));
    expect(ids.size).toBe(1);
    expect(await asTenant(o.orgId, () => db().salesInvoice.count())).toBe(1);
  });
});

describe('concurrency: shared balances', () => {
  it('lets simultaneous credit bills share a customer’s limit, never exceed it', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Cement bag', salePriceMinor: 4_000, taxRate: 0 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 20_000, unitCostMinor: 3_000 }]);
    const c = await api().post(`${V}/customers`).set(auth(o.token)).send({ name: 'Credit shop', phone: '9876500077', creditLimitMinor: 10_000 });
    expect(c.status).toBe(201);
    // A cashier cannot approve over-limit credit (the owner can), so the limit applies to them.
    const email = `cashier-${Date.now()}@example.test`;
    const u = await api().post(`${V}/users`).set(auth(o.token)).send({ name: 'Cash Ier', email, password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: true, branchIds: [] } });
    expect(u.status).toBe(201);
    const cashier = await login(email);
    const bill = () => api().post(`${V}/sales`).set(auth(cashier)).send({ branchId: o.branchId, customerId: c.body.id, lines: [{ productId: p.id, qtyMilli: 1_000 }], payments: [] });
    const res = await Promise.all(Array.from({ length: 4 }, bill));
    expect(res.filter((r) => r.status === 201)).toHaveLength(2); // 2 × ₹40 fits ₹100; a third would not
    for (const r of res.filter((x) => x.status !== 201)) expect(r.body.error.code).toBe('CREDIT_LIMIT');
    const after = await api().get(`${V}/customers/${c.body.id}`).set(auth(o.token));
    expect(after.body.customer.balanceMinor).toBe(8_000);
  });

  it('settles a purchase order’s status correctly when two receipts for different lines arrive together', async () => {
    const o = await businessOrg();
    const a = await product(o.token, { name: 'Line A', salePriceMinor: 2_000, taxRate: 0 });
    const b = await product(o.token, { name: 'Line B', salePriceMinor: 2_000, taxRate: 0 });
    const s = await api().post(`${V}/suppliers`).set(auth(o.token)).send({ name: 'Twin Traders', phone: '9876500088' });
    expect(s.status).toBe(201);
    const po = await api().post(`${V}/purchase-orders`).set(auth(o.token)).send({ supplierId: s.body.id, branchId: o.branchId, lines: [{ productId: a.id, qtyMilli: 5_000, unitPriceMinor: 1_000 }, { productId: b.id, qtyMilli: 5_000, unitPriceMinor: 1_000 }] });
    expect(po.status).toBe(201);
    expect((await api().post(`${V}/purchase-orders/${po.body.id}/approve`).set(auth(o.token))).status).toBe(200);
    const receive = (productId: string) => api().post(`${V}/purchases`).set(auth(o.token)).send({ supplierId: s.body.id, branchId: o.branchId, purchaseOrderId: po.body.id, lines: [{ productId, qtyMilli: 5_000, unitPriceMinor: 1_000 }] });
    const [ra, rb] = await Promise.all([receive(a.id), receive(b.id)]);
    expect([ra.status, rb.status]).toEqual([201, 201]);
    const row = await asTenant(o.orgId, () => db().purchaseOrder.findUnique({ where: { id: po.body.id }, include: { lines: true } }));
    expect(row?.status).toBe('received');
    expect(row?.lines.map((l) => l.receivedQtyMilli)).toEqual([5_000, 5_000]);
  });
});

describe('ledgers reconcile', () => {
  it('keeps stock balances equal to the movement ledger, and every journal entry balanced', async () => {
    const o = await businessOrg();
    const p1 = await product(o.token, { name: 'Rice 1 kg', salePriceMinor: 6_000, taxRate: 0 });
    const p2 = await product(o.token, { name: 'Dal 1 kg', salePriceMinor: 12_000, taxRate: 0 });
    await openingStock(o.token, o.warehouseId, [{ productId: p1.id, qtyMilli: 50_000, unitCostMinor: 4_500 }, { productId: p2.id, qtyMilli: 30_000, unitCostMinor: 9_000 }]);
    for (let i = 0; i < 6; i++) {
      const [id, price] = i % 2 ? [p1.id, 6_000] : [p2.id, 12_000];
      const qty = (2 + i) * 1_000;
      const r = await sell(o, id, qty, (price * qty) / 1_000);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
    const inv = await asTenant(o.orgId, () => db().salesInvoice.findFirst({ where: { kind: 'invoice' } }));
    if (!inv) throw new Error('no invoice');
    await openTill(o.token, o.branchId);
    const ret = await api().post(`${V}/sales/${inv.id}/return`).set(auth(o.token)).send({ lines: [{ index: 0, qtyMilli: 1_000 }], refundMethod: 'cash', reason: 'Damaged pack' });
    expect(ret.status, JSON.stringify(ret.body)).toBe(201);

    const drift = await admin((c) =>
      c.query(
        `SELECT b."productId", b."warehouseId", b.q AS balance, coalesce(m.q, 0) AS ledger
           FROM (SELECT "productId", "warehouseId", sum("qtyMilli") q FROM stock_balances WHERE "organizationId" = $1 GROUP BY 1, 2) b
           FULL JOIN (SELECT "productId", "warehouseId", sum("qtyMilli") q FROM stock_movements WHERE "organizationId" = $1 GROUP BY 1, 2) m
             USING ("productId", "warehouseId")
          WHERE coalesce(b.q, 0) <> coalesce(m.q, 0)`,
        [o.orgId],
      ),
    );
    expect(drift.rows).toEqual([]);

    const unbalanced = await admin((c) =>
      c.query(`SELECT "entryId" FROM journal_lines WHERE "organizationId" = $1 GROUP BY 1 HAVING sum("debitMinor") <> sum("creditMinor")`, [o.orgId]),
    );
    expect(unbalanced.rows).toEqual([]);
    const tb = await api().get(`${V}/financials/trial-balance`).set(auth(o.token));
    expect(tb.body.totals.balanced).toBe(true);
  });
});

describe('query performance', () => {
  it('answers paginated product and invoice lists from indexes, within budget, on a few thousand rows', async () => {
    const o = await businessOrg();
    await asTenant(o.orgId, () =>
      db().product.createMany({ data: Array.from({ length: 3_000 }, (_, i) => ({ name: `Bulk item ${i}`, sku: `BULK-${i}`, salePriceMinor: 1_000 + i })) }),
    );
    await admin((c) => c.query('ANALYZE products'));
    const t0 = performance.now();
    const page = await api().get(`${V}/products?limit=50&q=Bulk`).set(auth(o.token));
    const ms = performance.now() - t0;
    expect(page.status).toBe(200);
    expect(page.body.items.length).toBe(50);
    expect(ms).toBeLessThan(1_500); // generous: CI machines vary; locally this is ~50 ms

    // The tenant-scoped lookups the list endpoints make use an index, not a sequential scan.
    const plan = await admin(async (c) => {
      await c.query('SET enable_seqscan = off');
      const r = await c.query(`EXPLAIN SELECT id FROM products WHERE "organizationId" = $1 AND sku = 'BULK-10'`, [o.orgId]);
      return r.rows.map((x) => x['QUERY PLAN']).join('\n');
    });
    expect(plan).toMatch(/Index/);
  });
});

describe('migrations', () => {
  it('replay on an empty database to exactly the current schema (no drift), so deploys match what the code expects', async () => {
    const shadow = `${testDb.name}_shadow`;
    const shadowUrl = (() => { const u = new URL(testDb.adminUrl()); u.pathname = `/${shadow}`; return u.toString(); })();
    await admin((c) => c.query(`CREATE DATABASE ${shadow}`));
    try {
      const r = spawnSync(join(root, 'node_modules/.bin/prisma'), ['migrate', 'diff', '--from-migrations', 'prisma/migrations', '--to-schema', 'prisma/schema', '--exit-code'], {
        cwd: root, env: { ...process.env, SHADOW_DATABASE_URL: shadowUrl, DATABASE_MIGRATE_URL: testDb.adminUrl() }, encoding: 'utf8',
      });
      expect(r.status, r.stdout + r.stderr).toBe(0);
    } finally {
      await admin((c) => c.query(`DROP DATABASE IF EXISTS ${shadow} WITH (FORCE)`));
    }
  });
});

describe('backup and restore', () => {
  // pg_dump must be at least the server's major version; skip (and say so) where the tools are older.
  const tool = spawnSync('pg_dump', ['--version'], { encoding: 'utf8' });
  const toolMajor = Number(/(\d+)\./.exec(tool.stdout ?? '')?.[1] ?? 0);
  it('backs up, restores into an empty database, and verifies every table’s rows and checksum', async () => {
    const serverMajor = await admin(async (c) => Number((await c.query('SHOW server_version_num')).rows[0].server_version_num) / 10_000 | 0);
    if (!toolMajor || toolMajor < serverMajor) {
      // In CI the drill must run (the workflow installs matching client tools); locally, say so and skip.
      if (process.env.CI) throw new Error(`backup drill cannot run: pg_dump ${toolMajor || 'missing'} < server ${serverMajor}`);
      console.warn(`backup drill skipped: pg_dump ${toolMajor || 'missing'} < server ${serverMajor}`);
      return;
    }
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Backed up', salePriceMinor: 2_000, taxRate: 0 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 3_000, unitCostMinor: 1_000 }]);
    expect((await sell(o, p.id, 1_000, 2_000)).status).toBe(201);

    const dir = mkdtempSync(join(tmpdir(), 'gdf-backup-'));
    const target = `${testDb.name}_restore`;
    const targetUrl = (() => { const u = new URL(testDb.adminUrl()); u.pathname = `/${target}`; return u.toString(); })();
    const script = join(root, '..', '..', 'scripts', 'db-backup.mjs');
    const env = { ...process.env, GDF_ALLOW_REMOTE_RESTORE: '' };
    try {
      await admin((c) => c.query(`CREATE DATABASE ${target}`));
      // As in a backup from Neon: rights of its internal role, which the target does not know. They must not stop the restore.
      await admin((c) => c.query("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cloud_admin') THEN CREATE ROLE cloud_admin; END IF; END $$"));
      await admin((c) => c.query('ALTER DEFAULT PRIVILEGES FOR ROLE cloud_admin IN SCHEMA public GRANT SELECT ON TABLES TO PUBLIC'));
      execFileSync(process.execPath, [script, 'backup', testDb.adminUrl(), dir], { env, stdio: 'pipe' });
      const [sub] = readdirSync(dir);
      if (!sub) throw new Error('no backup written');
      const archive = join(dir, sub);
      execFileSync(process.execPath, [script, 'restore', archive, targetUrl], { env, stdio: 'pipe' });
      const out = execFileSync(process.execPath, [script, 'verify', archive, targetUrl], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      expect(out).toMatch(/match|ok|verified/i);
      const left = await admin((c) => c.query('SELECT count(*)::int AS n FROM pg_default_acl'), targetUrl);
      expect(left.rows[0].n).toBe(0);
      // A restore over a database that already has tables is refused without --drop.
      const again = spawnSync(process.execPath, [script, 'restore', archive, targetUrl], { env, encoding: 'utf8' });
      expect(again.status).not.toBe(0);
    } finally {
      await admin((c) => c.query('DROP OWNED BY cloud_admin'));
      await admin((c) => c.query('DROP ROLE cloud_admin'));
      await admin((c) => c.query(`DROP DATABASE IF EXISTS ${target} WITH (FORCE)`));
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
