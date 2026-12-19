import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, useDatabase } from './helpers';

useDatabase();

/** Zod 4 applies `.default()` inside `.partial()`: edits must change only what the client sent. */
describe('partial edits', () => {
  it('keeps pay and statutory settings when only the phone of an employee changes', async () => {
    const o = await businessOrg();
    const e = await api().post('/api/v1/employees').set(auth(o.token)).send({ name: 'Divya S', joinDate: '2025-01-10', designation: 'Cashier', department: 'Store', monthlyCtcMinor: 1_800_000, pfApplicable: false, weeklyOff: [0, 6] });
    expect(e.status).toBe(201);
    const before = (await api().get(`/api/v1/employees/${e.body._id}`).set(auth(o.token))).body;
    const r = await api().patch(`/api/v1/employees/${e.body._id}`).set(auth(o.token)).send({ phone: '9876500011' });
    expect(r.status).toBe(200);
    const after = (await api().get(`/api/v1/employees/${e.body._id}`).set(auth(o.token))).body;
    const pick = (x: Record<string, unknown>) => { const v = (x.employee ?? x) as Record<string, unknown>; return { ctc: v.monthlyCtcMinor, pf: v.pfApplicable, esi: v.esiApplicable, off: v.weeklyOff, name: v.name }; };
    expect(pick(after)).toEqual(pick(before));
    expect(((after.employee ?? after) as { phone: string }).phone).toBe('9876500011');
  });

  it('keeps product pricing and tax when only the name changes', async () => {
    const o = await businessOrg();
    const p = await api().post('/api/v1/products').set(auth(o.token)).send({ name: 'Basmati 25 kg', salePriceMinor: 285_000, taxRate: 500, priceIncludesTax: false, reorderLevelMilli: 10_000 });
    const r = await api().patch(`/api/v1/products/${p.body._id}`).set(auth(o.token)).send({ name: 'Basmati rice 25 kg' });
    expect(r.status).toBe(200);
    const after = (await api().get(`/api/v1/products/${p.body._id}`).set(auth(o.token))).body;
    const v = after.product ?? after;
    expect([v.name, v.salePriceMinor, v.taxRate, v.priceIncludesTax, v.reorderLevelMilli]).toEqual(['Basmati rice 25 kg', 285_000, 500, false, 10_000]);
  });
});
