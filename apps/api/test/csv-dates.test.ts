/** A file shows the same day as the bill, also for bills made between midnight and 05:30, when it is still yesterday in UTC. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/db/client';
import { businessDay, businessTime, csvCell } from '../src/lib/csv';
import { drainJobs } from '../src/lib/jobs/queue';
import { businessOrg, product, useDatabase } from './helpers';
import { get, inTenant, made, post, put, read, type Json, type Org } from './pack-kit';

useDatabase();
afterEach(() => { vi.useRealTimers(); });

/** 1 January 2026 in India. */
const TIMES = ['00:00:00', '02:00:00', '05:29:59', '05:30:00', '23:59:59'];
const at = (time: string) => new Date(`2026-01-01T${time}+05:30`);

describe('the day in a cell', () => {
  it('is the Indian day at every hour', () => {
    for (const t of TIMES) expect(csvCell(at(t)), t).toBe('2026-01-01');
    expect(csvCell(new Date(+at('00:00:00') - 1))).toBe('2025-12-31');
  });
  it('stays the same for a date without a time, which is stored as midnight UTC', () => {
    for (const d of ['2026-01-01', '2026-02-28', '2028-02-29', '2026-12-31']) expect(csvCell(new Date(`${d}T00:00:00Z`))).toBe(d);
  });
  it('does not depend on the time zone of the server', () => {
    const was = process.env.TZ;
    try {
      for (const tz of ['UTC', 'America/New_York', 'Asia/Tokyo']) { process.env.TZ = tz; expect([businessDay(at('02:00:00')), businessTime(at('02:00:00'))], tz).toEqual(['2026-01-01', '2026-01-01 02:00']); }
    } finally { process.env.TZ = was; }
  });
});

describe('files', () => {
  const bills = async (o: Org) => {
    const p = await product(o.token, { name: 'Alignment check', kind: 'service', salePriceMinor: 10_000, taxRate: 0, trackInventory: false });
    const numbers: string[] = [];
    for (const t of TIMES) {
      const inv = await made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1_000 }], payments: [{ method: 'upi', amountMinor: 10_000 }] }));
      await inTenant(o, () => db().salesInvoice.update({ where: { id: inv.id }, data: { date: at(t) } }));
      numbers.push(inv.number);
    }
    return numbers;
  };
  const days = (csv: string) => new Map(csv.replace(/^\ufeff/, '').split('\r\n').slice(1).map((l) => { const [day, number] = l.split(','); return [number!, day!] as const; }));

  it('the sales register has the day of the screen, directly and as a background export', async () => {
    const o = await businessOrg();
    const numbers = await bills(o);
    const q = 'from=2026-01-01&to=2026-01-01';
    const screen = await get(o.token, `/reports/sales-register?${q}`);
    expect(screen.rows).toHaveLength(TIMES.length);
    for (const r of screen.rows as Json[]) expect(new Date(r.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })).toBe('2026-01-01');
    const direct = days((await read(o.token, `/reports/sales-register?${q}&format=csv`)).text);
    expect(numbers.map((x) => direct.get(x))).toEqual(TIMES.map(() => '2026-01-01'));
    const run = await made(post(o.token, '/exports', { kind: 'report:sales-register', params: { from: '2026-01-01', to: '2026-01-01' } }));
    await drainJobs();
    const { url } = await made(post(o.token, `/job-runs/${run.id}/link`));
    const file = await read(o.token, (url as string).replace('/api/v1', ''));
    const filed = days(file.text ?? (file.body as Buffer).toString('utf8'));
    expect(numbers.map((x) => filed.get(x))).toEqual(TIMES.map(() => '2026-01-01'));
    // A bill of the first night belongs to January and not to December.
    expect((await get(o.token, '/reports/sales-register?from=2025-12-31&to=2025-12-31')).rows).toHaveLength(0);
  });

  it('answers of a form show Indian time, and a file made at night is named after the new day', async () => {
    const o = await businessOrg();
    await made(put(o.token, '/customization/forms/visit', { data: { name: 'Visit', fields: [{ key: 'note', label: 'Note', type: 'text' }, { key: 'count', label: 'Count', type: 'number' }] } }));
    const s = await made(post(o.token, '/forms/visit/submissions', { values: { note: '=1+1', count: -5 } }));
    await inTenant(o, () => db().formSubmission.update({ where: { id: s.id }, data: { createdAt: at('02:00:00') } }));
    vi.useFakeTimers({ toFake: ['Date'], now: at('02:00:00') });
    const r = await read(o.token, '/forms/visit/submissions/export');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.text).toContain('2026-01-01 02:00');
    // A formula stays text, a negative number stays a number.
    expect(r.text).toContain("'=1+1,-5");
    expect(r.headers['content-disposition']).toContain('visit-2026-01-01.csv');
  });
});
