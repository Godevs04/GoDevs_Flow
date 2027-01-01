/** Short names for the tests of the trade packs. */
import { expect } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, type businessOrg } from './helpers';

export type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Org = Awaited<ReturnType<typeof businessOrg>>;
const V = '/api/v1';
let seq = 0;
export const post = (t: string, p: string, b: object = {}, key = `k-${++seq}`) => api().post(V + p).set(auth(t)).set('Idempotency-Key', key).send(b);
export const patch = (t: string, p: string, b: object) => api().patch(V + p).set(auth(t)).send(b);
export const put = (t: string, p: string, b: object) => api().put(V + p).set(auth(t)).send(b);
export const del = (t: string, p: string) => api().delete(V + p).set(auth(t));
export const read = (t: string, p: string) => api().get(V + p).set(auth(t));
type Call = ReturnType<typeof post>;
export const get = async (t: string, p: string): Promise<Json> => { const r = await read(t, p); expect(r.status, `${p}: ${JSON.stringify(r.body)}`).toBe(200); return r.body; };
export const made = async (r: Call): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
export const refused = async (r: Call, code: number): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBe(code); return x.body.error; };
export const inTenant = <T>(o: { orgId: string }, fn: () => Promise<T>) => runWithTenant({ organizationId: o.orgId }, fn);
/** Units (not thousandths) of an item, in one location or in all. */
export const stock = (o: Org, productId: string, warehouseId?: string) => inTenant(o, async () => Number((await db().stockBalance.aggregate({ where: { productId, ...(warehouseId ? { warehouseId } : {}) }, _sum: { qtyMilli: true } }))._sum.qtyMilli ?? 0) / 1000);
export const ledger = (o: Org, code: string) => inTenant(o, async () => {
  const r = await db().journalLine.aggregate({ where: { account: { code } }, _sum: { debitMinor: true, creditMinor: true } });
  return Number(r._sum.debitMinor ?? 0) - Number(r._sum.creditMinor ?? 0);
});
/** The books balance, and every item's movements add up to what the shelves hold. */
export async function booksAgree(o: Org) {
  await inTenant(o, async () => {
    const j = await db().journalLine.aggregate({ _sum: { debitMinor: true, creditMinor: true } });
    expect(Number(j._sum.debitMinor)).toBe(Number(j._sum.creditMinor));
    const [m, b] = [await db().stockMovement.groupBy({ by: ['productId'], _sum: { qtyMilli: true } }), await db().stockBalance.groupBy({ by: ['productId'], _sum: { qtyMilli: true } })];
    const held = new Map(b.map((x) => [x.productId, Number(x._sum.qtyMilli)]));
    for (const x of m) expect(held.get(x.productId) ?? 0).toBe(Number(x._sum.qtyMilli));
  });
}
export const cash = (amountMinor: number) => [{ method: 'cash', amountMinor }];
export const daysOn = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
/** A second branch with its own stock location. */
export async function secondBranch(o: Org, name = 'Branch Two') {
  const b = await made(post(o.token, '/branches', { name, code: 'B2', city: 'Erode', state: 'Tamil Nadu' }));
  const w = (await get(o.token, '/warehouses')).items.find((x: Json) => x.branchId === b.id) ?? (await made(post(o.token, '/warehouses', { name: `${name} store`, code: 'W2', branchId: b.id })));
  return { branchId: b.id as string, warehouseId: w.id as string };
}
export const trade = (o: Org, change: Json) => get(o.token, '/settings/business').then((s) => made(patch(o.token, '/settings/business', { tradeConfig: { ...s.tradeConfig, ...change, returns: { ...s.tradeConfig.returns, ...change.returns } } }) as Call));
/** What TeamGoDevs would agree with one customer, whatever the plan. */
export const agree = (o: { orgId: string }, features: Record<string, unknown>) => inTenant(o, async () => {
  const s = (await db().subscription.findFirst())!;
  await db().subscription.updateMany({ data: { features: { ...(s.features as object), ...features } as Json } });
});
/** What Growth has, and what Professional adds. */
export const DEALERS = { 'wholesale.price_lists': true, 'wholesale.sales_orders': true };
export const ADVANCED = { ...DEALERS, 'wholesale.advanced': true };
/** Balance of the account with this subtype, whatever its number. */
export const ledgerOf = (o: Org, subtype: string) => inTenant(o, async () => {
  const r = await db().journalLine.aggregate({ where: { account: { subtype } }, _sum: { debitMinor: true, creditMinor: true } });
  return Number(r._sum.debitMinor ?? 0) - Number(r._sum.creditMinor ?? 0);
});
/** The books and the rows of GST credit say the same. For shops without purchases from before the credit had states. */
export async function creditAgrees(o: Org) {
  const s = await inTenant(o, () => db().gstCredit.aggregate({ _sum: Object.fromEntries(['waiting', 'claimed', 'givenBack', 'lost'].flatMap((p) => ['Cgst', 'Sgst', 'Igst', 'Cess'].map((h) => [`${p}${h}Minor`, true]))) as Record<string, true> }));
  const sum = (k: string) => Number((s._sum as Json)[k] ?? 0);
  const all = (p: string) => ['Cgst', 'Sgst', 'Igst', 'Cess'].reduce((a, h) => a + sum(`${p}${h}Minor`), 0);
  expect([await ledgerOf(o, 'gst_waiting'), await ledgerOf(o, 'gst_given_back'), await ledgerOf(o, 'gst_lost')]).toEqual([all('waiting'), all('givenBack'), all('lost')]);
  expect([await ledger(o, '1301'), await ledger(o, '1302'), await ledger(o, '1303'), await ledger(o, '1304')]).toEqual(['Cgst', 'Sgst', 'Igst', 'Cess'].map((h) => sum(`claimed${h}Minor`)));
}
/** Claims all that can be claimed of a purchase, as somebody who saw the bill on the portal. */
export async function claimGst(o: Org, receiptId: string, returnMonth = daysOn(0).slice(0, 7)) {
  const c = (await get(o.token, `/gst-credits?list=all&receiptId=${receiptId}`)).items[0];
  return made(post(o.token, '/gst-credits/claim', { items: [{ creditId: c.id, amountMinor: c.claimableMinor }], returnMonth, received: true, forBusiness: true, seenOnPortal: true }));
}
