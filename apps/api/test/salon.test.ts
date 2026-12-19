import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

const tb = async (token: string) => (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body.totals.balanced;
const local = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = (hhmm: string) => new Date(`${local(new Date(Date.now() + 86_400_000))}T${hhmm}:00`).toISOString();

async function salon() {
  const o = await businessOrg();
  const stylist = async (name: string) => {
    const e = await api().post('/api/v1/employees').set(auth(o.token)).send({ name, joinDate: '2024-02-01', designation: 'Senior stylist', department: 'Floor', monthlyCtcMinor: 2_200_000, isCommissionEarner: true, commissionRate: 1000, branchId: o.branchId });
    expect(e.status).toBe(201);
    return e.body as { _id: string; name: string };
  };
  const priya = await stylist('Priya Raman');
  const arun = await stylist('Arun Kumar');
  const haircut = await api().post('/api/v1/salon/services').set(auth(o.token)).send({ name: 'Haircut & styling', priceMinor: 50_000, minutes: 30, taxRate: 1800, commissionRate: 1500 });
  const facial = await api().post('/api/v1/salon/services').set(auth(o.token)).send({ name: 'Gold facial', priceMinor: 118_000, minutes: 60, taxRate: 1800, sac: '999722' });
  expect(haircut.status).toBe(201);
  const shampoo = await product(o.token, { name: 'Argan shampoo 250 ml', salePriceMinor: 65_000, taxRate: 1800, purchasePriceMinor: 40_000 });
  await openingStock(o.token, o.warehouseId, [{ productId: shampoo._id, qtyMilli: 10_000, unitCostMinor: 40_000 }]);
  const client = await api().post('/api/v1/customers').set(auth(o.token)).send({ name: 'Nandhini Suresh', phone: '9884012345' });
  expect(client.status).toBe(201);
  return { o, priya, arun, haircut: haircut.body, facial: facial.body, shampoo, client: client.body };
}

async function deskUser(owner: string) {
  const email = `desk-${randomUUID().slice(0, 6)}@example.test`;
  const u = await api().post('/api/v1/users').set(auth(owner)).send({ name: 'Front desk', email, password: PASSWORD, roleIds: [await roleId(owner, 'salon_front_desk')], branchAccess: { all: true, branchIds: [] } });
  expect(u.status).toBe(201);
  return login(email);
}

describe('salon', () => {
  it('books stylists without overlaps', async () => {
    const { o, priya, arun, haircut, facial, client } = await salon();
    const book = (staffId: string, start: string, serviceIds = [haircut._id]) => api().post('/api/v1/salon/appointments').set(auth(o.token)).send({ branchId: o.branchId, customerId: client._id, serviceIds, staffId, start });
    const a = await book(priya._id, at('10:00'), [haircut._id, facial._id]);
    expect(a.status).toBe(201);
    expect(new Date(a.body.end).getTime() - new Date(a.body.start).getTime()).toBe(90 * 60_000);
    expect((await book(priya._id, at('11:00'))).status).toBe(409); // inside 10:00–11:30
    expect((await book(priya._id, at('09:45'))).status).toBe(409); // overlaps the start
    expect((await book(arun._id, at('10:00'))).status).toBe(201); // another stylist is free
    expect((await book(priya._id, at('11:30'))).status).toBe(201); // back to back is fine
    const race = await Promise.all([book(arun._id, at('15:00')), book(arun._id, at('15:15'))]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 409]);
    // cancelling frees the time
    await api().post(`/api/v1/appointments/${a.body._id}/status`).set(auth(o.token)).send({ status: 'cancelled' });
    expect((await book(priya._id, at('10:30'))).status).toBe(201);
    const cal = await api().get(`/api/v1/salon/calendar?date=${local(new Date(Date.now() + 86_400_000))}`).set(auth(o.token));
    expect(cal.body.staff.map((s: { name: string }) => s.name)).toEqual(['Arun Kumar', 'Priya Raman']);
    expect(cal.body.items.length).toBe(5);
  });

  it('sells a package and a membership, redeems sessions at checkout with retail stock, and pays commission from invoices', async () => {
    const { o, priya, haircut, facial, shampoo, client } = await salon();
    const desk = await deskUser(o.token);

    const plan = await api().post('/api/v1/salon/package-plans').set(auth(o.token)).send({ name: 'Gold facial × 3', priceMinor: 300_000, taxRate: 1800, validityDays: 180, items: [{ serviceId: facial._id, sessions: 3 }] });
    expect(plan.status).toBe(201);
    expect((await api().post('/api/v1/salon/package-plans').set(auth(desk)).send({ name: 'Nope', priceMinor: 100, items: [{ serviceId: facial._id, sessions: 1 }] })).status).toBe(403);
    const pkKey = randomUUID();
    const pkg = await api().post('/api/v1/salon/packages').set(auth(desk)).set('idempotency-key', pkKey).send({ branchId: o.branchId, planId: plan.body._id, customerId: client._id, payments: [{ method: 'upi', amountMinor: 300_000 }] });
    expect(pkg.status).toBe(201);
    expect(pkg.body.items[0].sessions).toBe(3);
    expect(pkg.body.invoiceNumber).toMatch(/^INV\//);
    const pkgAgain = await api().post('/api/v1/salon/packages').set(auth(desk)).set('idempotency-key', pkKey).send({ branchId: o.branchId, planId: plan.body._id, customerId: client._id, payments: [{ method: 'upi', amountMinor: 300_000 }] });
    expect(pkgAgain.body._id).toBe(pkg.body._id);
    const sessionValue = pkg.body.items[0].sessionValueMinor;
    expect(sessionValue).toBe(Math.floor(254_238 / 3)); // ₹3,000 incl. 18% → taxable ₹2,542.38

    const mplan = await api().post('/api/v1/salon/membership-plans').set(auth(o.token)).send({ name: 'Gold', feeMinor: 150_000, discountRate: 1500, appliesTo: 'services', validityDays: 365 });
    expect(mplan.status).toBe(201);
    const mem = await api().post('/api/v1/salon/memberships').set(auth(desk)).send({ branchId: o.branchId, planId: mplan.body._id, customerId: client._id, payments: [{ method: 'cash', amountMinor: 150_000 }] });
    expect(mem.status).toBe(201);
    expect((await api().post('/api/v1/salon/memberships').set(auth(desk)).send({ branchId: o.branchId, planId: mplan.body._id, customerId: client._id, payments: [] })).status).toBe(409);

    const appt = await api().post('/api/v1/salon/appointments').set(auth(desk)).send({ branchId: o.branchId, customerId: client._id, serviceIds: [haircut._id, facial._id], staffId: priya._id, start: at('10:00') });
    expect(appt.status).toBe(201);
    const body = {
      branchId: o.branchId, appointmentId: appt.body._id,
      services: [{ productId: haircut._id, staffId: priya._id }, { productId: facial._id, staffId: priya._id, packageId: pkg.body._id }],
      products: [{ productId: shampoo._id, qtyMilli: 1000, staffId: priya._id }],
    };
    const q = await api().post('/api/v1/salon/checkout').set(auth(desk)).send({ ...body, preview: true });
    expect(q.status).toBe(200);
    expect(q.body.membership.discountRate).toBe(1500);
    // 15% off ₹500 = ₹425, facial from the package = ₹0, shampoo ₹650 (membership covers services only)
    expect(q.body.totalMinor).toBe(107_500);
    const key = randomUUID();
    const inv = await api().post('/api/v1/salon/checkout').set(auth(desk)).set('idempotency-key', key).send({ ...body, payments: [{ method: 'card', amountMinor: 107_500 }] });
    expect(inv.status).toBe(201);
    expect(inv.body.totalMinor).toBe(107_500);
    expect(inv.body.lines[0].discountRate).toBe(1500);
    expect(inv.body.lines[1].totalMinor).toBe(0);
    expect(inv.body.lines[1].name).toContain('session 1/3');
    const retry = await api().post('/api/v1/salon/checkout').set(auth(desk)).set('idempotency-key', key).send({ ...body, payments: [{ method: 'card', amountMinor: 107_500 }] });
    expect(retry.body._id).toBe(inv.body._id);
    const stock = await api().get(`/api/v1/products/${shampoo._id}`).set(auth(o.token));
    expect(stock.body.stock[0].qtyMilli).toBe(9_000);
    let p = (await api().get(`/api/v1/salon/packages?customerId=${client._id}`).set(auth(desk))).body.items[0];
    expect(p.items[0].used).toBe(1);
    // the appointment is closed and cannot be billed twice
    expect((await api().post('/api/v1/salon/checkout').set(auth(desk)).send(body)).status).toBe(409);

    // walk-in redemptions until the package runs out
    for (const n of [2, 3]) {
      const r = await api().post('/api/v1/salon/checkout').set(auth(desk)).send({ branchId: o.branchId, customerId: client._id, services: [{ productId: facial._id, staffId: priya._id, packageId: pkg.body._id }], payments: [] });
      expect(r.status).toBe(201);
      expect(r.body.lines[0].name).toContain(`session ${n}/3`);
    }
    p = (await api().get(`/api/v1/salon/packages?customerId=${client._id}`).set(auth(desk))).body.items[0];
    expect(p.status).toBe('exhausted');
    expect(p.redemptions).toHaveLength(3);
    const over = await api().post('/api/v1/salon/checkout').set(auth(desk)).send({ branchId: o.branchId, customerId: client._id, services: [{ productId: facial._id, staffId: priya._id, packageId: pkg.body._id }], payments: [] });
    expect(over.status).toBe(409);
    // another client's package is refused
    const other = await api().post('/api/v1/customers').set(auth(o.token)).send({ name: 'Someone Else', phone: '9000000001' });
    expect((await api().post('/api/v1/salon/checkout').set(auth(desk)).send({ branchId: o.branchId, customerId: other.body._id, services: [{ productId: facial._id, packageId: pkg.body._id }], payments: [] })).status).toBe(422);

    // commission: haircut on its own 15% of taxable; facial sessions at Priya's 10% of the session value; shampoo at 10%
    expect((await api().get('/api/v1/salon/commissions').set(auth(desk))).status).toBe(403);
    const c = await api().get('/api/v1/salon/commissions').set(auth(o.token));
    expect(c.status).toBe(200);
    const row = c.body.items.find((x: { name: string }) => x.name === 'Priya Raman');
    const haircutTaxable = inv.body.lines[0].taxableMinor;
    const shampooTaxable = inv.body.lines[2].taxableMinor;
    expect(row.services).toBe(4);
    expect(row.retail).toBe(1);
    expect(row.redeemed).toBe(3);
    expect(row.commissionMinor).toBe(Math.round(haircutTaxable * 0.15) + 3 * Math.round(sessionValue * 0.1) + Math.round(shampooTaxable * 0.1));

    const hist = await api().get(`/api/v1/salon/clients/${client._id}`).set(auth(desk));
    expect(hist.status).toBe(200);
    expect(hist.body.activeMembership.name).toBe('Gold');
    expect(hist.body.favourites[0]).toEqual({ name: 'Gold facial', count: 3 });
    expect((await api().put(`/api/v1/salon/clients/${client._id}/profile`).set(auth(desk)).send({ preferredStaffId: priya._id, preferences: 'Prefers ammonia-free colour; quiet chair by the window' })).status).toBe(200);

    expect(await tb(o.token)).toBe(true);
  });

  it('keeps salon data inside its organisation', async () => {
    const { o, client, facial } = await salon();
    const plan = await api().post('/api/v1/salon/package-plans').set(auth(o.token)).send({ name: 'Facial × 2', priceMinor: 200_000, items: [{ serviceId: facial._id, sessions: 2 }] });
    await api().post('/api/v1/salon/packages').set(auth(o.token)).send({ branchId: o.branchId, planId: plan.body._id, customerId: client._id, payments: [{ method: 'cash', amountMinor: 200_000 }] });
    const other = await businessOrg();
    expect((await api().get('/api/v1/salon/packages').set(auth(other.token))).body.items).toHaveLength(0);
    expect((await api().get('/api/v1/salon/package-plans').set(auth(other.token))).body.items).toHaveLength(0);
    expect((await api().get(`/api/v1/salon/clients/${client._id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().post('/api/v1/salon/packages').set(auth(other.token)).send({ branchId: other.branchId, planId: plan.body._id, customerId: client._id, payments: [] })).status).toBe(404);
  });
});
