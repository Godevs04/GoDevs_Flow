/** A2: imports, payments, cancelling, advances, new bills and undo in a random order. After every step the lists and the books are the same. */
import { expect, it } from 'vitest';
import { db } from '../src/db/client';
import { businessOrg, openingStock, openTill, product, useDatabase } from './helpers';
import { booksAgree, daysOn, get, inTenant, type Json, ledger, made, type Org, post, put } from './pack-kit';

useDatabase();

/** The same seed gives the same order, so a failure can be repeated: the message names seed and step. */
function dice(seed: number) {
  let a = seed;
  return (n: number) => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
}

async function same(o: Org, at: string) {
  await booksAgree(o);
  await inTenant(o, async () => {
    const sum = { _sum: { balanceMinor: true } } as const;
    const [c, s, open] = await Promise.all([db().customer.aggregate(sum), db().supplier.aggregate(sum), db().openingBill.findMany({ where: { undoneAt: null }, include: { settlements: true } })]);
    expect(Number(c._sum.balanceMinor ?? 0) - (await ledger(o, '1100')), `customers = 1100, ${at}`).toBe(0);
    expect(Number(s._sum.balanceMinor ?? 0) + (await ledger(o, '2000')), `suppliers = 2000, ${at}`).toBe(0);
    for (const b of open) expect(b.balanceMinor >= 0n && b.balanceMinor <= b.amountMinor, `old bill ${b.number}, ${at}`).toBe(true);
  });
}

it.each([11, 22, 33])('customers = 1100 and suppliers = 2000 after every step, order %i', { timeout: 120_000 }, async (seed) => {
  const roll = dice(seed);
  const pick = <T>(list: T[]) => list[roll(list.length)]!;
  const o = await businessOrg();
  await openTill(o.token, o.branchId);
  await made(put(o.token, '/opening', { startDate: daysOn(0) }));
  const p = await product(o.token, { name: 'Rice 1 kg', unit: 'pcs', salePriceMinor: 100_00, taxRate: 500 });
  await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 1_000_000, unitCostMinor: 60_00 }]);
  const people: Json[] = []; const vendors: Json[] = [];
  for (const n of [1, 2, 3]) {
    people.push(await made(post(o.token, '/customers', { name: `Customer ${n}`, creditLimitMinor: 100_000_00 })));
    vendors.push(await made(post(o.token, '/suppliers', { name: `Supplier ${n}` })));
  }
  const batches: string[] = []; const sales: string[] = []; const receipts: [string, string][] = []; const paid: [string, string][] = [];
  const amount = () => 1 + roll(3000_00);
  let n = 0;
  const steps: Record<string, () => Promise<Json>> = {
    bill: async () => {
      const customer = roll(2) === 0; const advance = roll(3) === 0;
      const r = await post(o.token, '/opening/bills', { party: customer ? 'customer' : 'supplier', partyId: pick(customer ? people : vendors).id, amountMinor: amount(), ...(advance ? { kind: 'advance', ...(customer ? { taxMinor: 0 } : {}) } : { number: `H-${++n}`, date: daysOn(-1 - roll(90)) }) });
      if (r.status < 300) batches.push(r.body.id);
      return r;
    },
    file: async () => {
      const who = pick(['customers', 'suppliers']); const day = daysOn(-1 - roll(90)).split('-').reverse().join('/');
      const csv = ['Name,Phone,Bill No,Bill Date,Amount', ...[0, 1, 2].map(() => `New ${++n},98${String(10_000_000 + n)},F-${n},${day},${amount() / 100}`)].join('\n');
      const c = await post(o.token, `/opening/import/${who}`, { csv });
      if (c.status >= 300) return c;
      const r = await post(o.token, `/opening/import/${who}`, { csv, token: c.body.token, commit: true });
      if (r.status < 300) batches.push(r.body.batch.id);
      return r;
    },
    accounts: async () => put(o.token, '/opening/accounts', { accounts: [{ code: '1000', amountMinor: amount() }, { code: '1010', amountMinor: amount() - 1500_00 }], gstCredit: { cgst: roll(100) } }),
    undo: async () => (batches.length ? post(o.token, `/opening/batches/${pick(batches)}/undo`, { reason: 'Random order' }) : null),
    sale: async () => {
      const r = await post(o.token, '/sales', { branchId: o.branchId, customerId: pick(people).id, lines: [{ productId: p.id, qtyMilli: 1000 * (1 + roll(5)) }], payments: [], applyAdvance: roll(2) === 0 });
      if (r.status < 300) sales.push((r.body.invoice ?? r.body).id);
      return r;
    },
    cancelSale: async () => (sales.length ? post(o.token, `/sales/${pick(sales)}/void`, { reason: 'Random order' }) : null),
    receive: async () => {
      const c = pick(people).id; const r = await post(o.token, `/customers/${c}/receipts`, { amountMinor: amount(), method: 'upi' });
      if (r.status < 300) receipts.push([c, (r.body.receipt ?? r.body).id]);
      return r;
    },
    cancelReceipt: async () => { if (!receipts.length) return null; const [c, id] = pick(receipts); return post(o.token, `/customers/${c}/receipts/${id}/void`, { reason: 'Random order' }); },
    pay: async () => {
      const s = pick(vendors).id; const r = await post(o.token, `/suppliers/${s}/payments`, { amountMinor: amount(), method: 'upi' });
      if (r.status < 300) paid.push([s, (r.body.payment ?? r.body).id]);
      return r;
    },
    cancelPayment: async () => { if (!paid.length) return null; const [s, id] = pick(paid); return post(o.token, `/suppliers/${s}/payments/${id}/void`, { reason: 'Random order' }); },
  };
  const names = Object.keys(steps); const done: Record<string, number> = {}; const said: Record<string, string> = {};
  for (let i = 0; i < 90; i++) {
    const name = i < 4 ? ['bill', 'file', 'sale', 'bill'][i]! : pick(names);
    const r = await steps[name]!();
    if (!r) continue;
    const at = `order ${seed}, step ${i} (${name})`;
    // A refusal is right in many cases (used already, cancelled already), a failure never.
    expect([200, 201, 409, 422], `${at}: ${JSON.stringify(r.body).slice(0, 300)}`).toContain(r.status);
    if (r.status < 300) done[name] = (done[name] ?? 0) + 1; else said[name] = r.body.error.message;
    await same(o, at);
  }
  // Every kind of step really happened, otherwise the order proves nothing.
  for (const name of names) expect(done[name] ?? 0, `${name} never worked: ${said[name]}`).toBeGreaterThan(0);
  expect((await get(o.token, '/reports/receivables')).rows).toBeDefined();
});
