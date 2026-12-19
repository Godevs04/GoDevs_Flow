#!/usr/bin/env node
/**
 * Concurrency and load check against a running API with seeded data (never production).
 *
 *   API_URL=http://127.0.0.1:4000/api/v1 node scripts/load-test.mjs [owner-email]
 *
 * 1. Billing burst: many cashiers bill at once on the same items. Afterwards it checks that invoice
 *    numbers are unique and gap-free, stock fell by exactly what was sold, and the books balance.
 * 2. Idempotency race: the same bill submitted 10 times in parallel with one key creates one invoice.
 * 3. Read mix: product search, stock, sales list, dashboard and trial balance under concurrency.
 * Prints latency percentiles per scenario. TOPUP=1 first adds stock (scratch databases only).
 */
import { randomUUID } from 'node:crypto';

const API = process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1';
const EMAIL = process.argv[2] ?? 'owner@cauverytraders.demo';
const PASSWORD = process.env.SEED_PASSWORD ?? 'GoDevs-demo-2026';
const BILLS = Number(process.env.BILLS ?? 300);
const WORKERS = Number(process.env.WORKERS ?? 25);
const READ_SECONDS = Number(process.env.READ_SECONDS ?? 20);
const READERS = Number(process.env.READERS ?? 40);
if (/prod/i.test(API) && !process.env.I_KNOW) throw new Error('Refusing to load-test what looks like production');

const login = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gdf-client': 'web' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
if (!login.ok) throw new Error(`login failed ${login.status}`);
const token = (await login.json()).accessToken;
const H = { authorization: `Bearer ${token}`, 'x-gdf-client': 'web', 'content-type': 'application/json' };
const get = (p) => fetch(`${API}${p}`, { headers: H }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const post = (p, body, extra = {}) => fetch(`${API}${p}`, { method: 'POST', headers: { ...H, ...extra }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : 0; };
const report = (name, lat, ok, total, secs) => console.log(`${name.padEnd(22)} ${String(ok).padStart(5)}/${total} ok  ${(ok / secs).toFixed(1).padStart(6)} req/s  p50 ${pct(lat, 50).toFixed(0)}ms  p95 ${pct(lat, 95).toFixed(0)}ms  p99 ${pct(lat, 99).toFixed(0)}ms  max ${lat.reduce((m, x) => (x > m ? x : m), 0).toFixed(0)}ms`);

// ---- pick a branch, warehouse and stocked items
const last = (await get('/sales?limit=1')).body.items[0];
const branchId = last.branchId;
const whs = (await get('/warehouses')).body.items.filter((w) => w.branchId === branchId);
let stock = (await get(`/stock?warehouseId=${whs[0]._id}&limit=200`)).body.items ?? [];
if (process.env.TOPUP) {
  // Scratch databases only: add stock to the eight untracked items so the burst measures billing, not stock-outs.
  const plain = stock.filter((s) => s.tracking !== 'batch' && s.tracking !== 'serial').slice(0, 8);
  const r = await post('/stock/adjustments', { warehouseId: whs[0]._id, reason: 'opening', note: 'Load-test top-up', lines: plain.map((s) => ({ productId: s._id, qtyMilli: 2_000_000, unitCostMinor: s.avgCostMinor || 100 })) });
  if (r.status !== 201) throw new Error(`top-up failed: ${JSON.stringify(r.body)}`);
  stock = (await get(`/stock?warehouseId=${whs[0]._id}&limit=200`)).body.items;
}
const items = stock.filter((s) => s.qtyMilli >= 50_000 && s.tracking !== 'batch' && s.tracking !== 'serial').sort((x, y) => y.qtyMilli - x.qtyMilli).slice(0, 8);
if (items.length < 2) throw new Error('Not enough stocked, untracked items in this branch to run the billing burst');
const pid = (s) => s._id;
const onHand = async () => {
  const rows = (await get(`/stock?warehouseId=${whs[0]._id}&limit=200`)).body.items;
  return new Map(rows.map((r) => [String(pid(r)), r.qtyMilli]));
};
const before = await onHand();
console.log(`Billing ${BILLS} bills with ${WORKERS} concurrent cashiers on ${items.length} items at ${whs[0].name}`);

// ---- 1. billing burst
const sold = new Map();
const numbers = [];
const lat = [];
let ok = 0;
const errors = {};
let next = 0;
const t0 = performance.now();
await Promise.all(Array.from({ length: WORKERS }, async () => {
  while (next < BILLS) {
    const i = next++;
    const a = items[i % items.length];
    const b = items[(i + 1) % items.length];
    const lines = [{ productId: pid(a), qtyMilli: 1000 }, { productId: pid(b), qtyMilli: 2000 }];
    const s = performance.now();
    const r = await post('/sales', { branchId, lines, payments: [{ method: 'cash', amountMinor: 50_000_000 }] }, { 'idempotency-key': randomUUID() });
    lat.push(performance.now() - s);
    if (r.status === 201) {
      ok++;
      numbers.push(r.body.number);
      for (const l of lines) sold.set(String(l.productId), (sold.get(String(l.productId)) ?? 0) + l.qtyMilli);
    } else {
      const k = `${r.status} ${r.body?.error?.code ?? ''}`;
      errors[k] = (errors[k] ?? 0) + 1;
    }
  }
}));
report('billing burst', lat, ok, BILLS, (performance.now() - t0) / 1000);
if (Object.keys(errors).length) console.log('  errors:', errors);

const unique = new Set(numbers);
const seqs = numbers.map((n) => Number(n.split('/').pop())).sort((x, y) => x - y);
const gaps = seqs.length ? seqs[seqs.length - 1] - seqs[0] + 1 - seqs.length : 0;
console.log(`  invoice numbers: ${unique.size} unique of ${numbers.length}; gaps in the range: ${gaps}`);
const after = await onHand();
let stockOk = true;
for (const [id, q] of sold) {
  const diff = (before.get(id) ?? 0) - (after.get(id) ?? 0);
  if (diff !== q) { stockOk = false; console.log(`  ✗ stock for ${id}: fell ${diff}, sold ${q}`); }
}
console.log(`  stock: ${stockOk ? 'fell by exactly what was sold' : 'MISMATCH'}`);

// ---- 2. idempotency race
const key = randomUUID();
const race = await Promise.all(Array.from({ length: 10 }, () => post('/sales', { branchId, lines: [{ productId: pid(items[0]), qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 50_000_000 }] }, { 'idempotency-key': key })));
const ids = new Set(race.filter((r) => r.status < 300).map((r) => r.body._id));
console.log(`idempotency race       10 parallel submits with one key → ${ids.size} invoice(s); statuses ${[...new Set(race.map((r) => r.status))].join(',')}`);

// ---- 3. read mix
const reads = ['/products?q=a&limit=50', `/stock?warehouseId=${whs[0]._id}&limit=50`, '/sales?limit=50', '/dashboard', '/financials/trial-balance', '/customers?limit=50'];
const rlat = [];
let rok = 0;
let rtotal = 0;
const rerr = {};
const end = performance.now() + READ_SECONDS * 1000;
const r0 = performance.now();
await Promise.all(Array.from({ length: READERS }, async (_, w) => {
  let i = w;
  while (performance.now() < end) {
    const p = reads[i++ % reads.length];
    const s = performance.now();
    const r = await fetch(`${API}${p}`, { headers: H });
    await r.arrayBuffer();
    rlat.push(performance.now() - s);
    rtotal++;
    if (r.ok) rok++; else rerr[`${r.status} ${p.split('?')[0]}`] = (rerr[`${r.status} ${p.split('?')[0]}`] ?? 0) + 1;
  }
}));
report('read mix', rlat, rok, rtotal, (performance.now() - r0) / 1000);
if (Object.keys(rerr).length) console.log('  errors:', rerr);

const tb = (await get('/financials/trial-balance')).body.totals;
console.log(`books after the run: trial balance ${tb.balanced ? 'balanced' : 'OUT OF BALANCE'}`);
if (!stockOk || unique.size !== numbers.length || gaps || ids.size !== 1 || !tb.balanced) process.exit(1);
