/** A1: 5,000 customers with 8,000 old bills in two files, each checked and saved in time. The limit here is for a local database. */
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { businessOrg, useDatabase } from './helpers';
import { booksAgree, daysOn, get, inTenant, ledger, made, post, put } from './pack-kit';
import { db } from '../src/db/client';

useDatabase();
const day = daysOn(-20).split('-').reverse().join('/');
const file = (from: number, people: number, second: number) => {
  const rows = ['Name,Phone,Bill No,Bill Date,Amount'];
  for (let i = 0; i < people; i++) {
    rows.push(`Shop ${from + i},9${String(800000000 + from + i)},A${from + i},${day},${100 + (i % 7)}.25`);
    if (i < second) rows.push(`Shop ${from + i},9${String(800000000 + from + i)},B${from + i},${day},10`);
  }
  return rows.join('\n');
};

it('takes two files of 4,000 bills', { timeout: 120_000 }, async () => {
  const o = await businessOrg();
  await made(put(o.token, '/opening', { startDate: daysOn(0) }));
  const times: Record<string, number> = {};
  const timed = async <T>(name: string, f: () => Promise<T>) => { const t = Date.now(); const r = await f(); times[name] = Date.now() - t; return r; };
  for (const [n, csv] of [file(0, 2500, 1500), file(2500, 2500, 1500)].entries()) {
    const c = await timed(`check ${n + 1}`, () => made(post(o.token, '/opening/import/customers', { csv })));
    expect(c).toMatchObject({ rows: 4000, bills: 4000, people: { new: 2500 }, counts: { problem: 0, decide: 0 } });
    const s = await timed(`save ${n + 1}`, () => made(post(o.token, '/opening/import/customers', { csv, token: c.token, commit: true })));
    if (n === 1) await timed('undo 2', () => made(post(o.token, `/opening/batches/${s.batch.id}/undo`, { reason: 'Only a measurement' })));
  }
  if (process.env.SPEED_LOG) writeFileSync(process.env.SPEED_LOG, JSON.stringify(times));
  expect((await get(o.token, '/reports/receivables')).rows).toHaveLength(2500);
  await booksAgree(o);
  const c = await inTenant(o, () => db().customer.aggregate({ _sum: { balanceMinor: true }, where: { archivedAt: null }, _count: true }));
  expect(c._count).toBe(2500);
  expect(Number(c._sum.balanceMinor)).toBe(await ledger(o, '1100'));
  for (const [name, ms] of Object.entries(times)) expect(ms, name).toBeLessThan(30_000);
});
