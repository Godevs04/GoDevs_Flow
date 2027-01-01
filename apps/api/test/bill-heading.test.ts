import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, openTill, product, useDatabase } from './helpers';

useDatabase();

/** What a new shop sees on its first bill, before and after it fills in its details. */
describe('the head of a bill', () => {
  it('carries the full address typed in Settings, and says "Tax invoice" only with a GSTIN', async () => {
    const o = await businessOrg({ gstin: '' });
    const h = auth(o.token);
    const branch = (await api().get('/api/v1/branches').set(h)).body.items[0] as { id: string; address?: { city?: string; line1?: string } };
    expect(branch.address?.line1).toBeUndefined();
    const city = branch.address?.city ?? 'Coimbatore';
    const saved = await api().patch('/api/v1/organization').set(h).send({ address: { line1: '14, Bazaar Street', city, state: 'Tamil Nadu', postalCode: '638001' } });
    expect(saved.status).toBe(200);

    await openTill(o.token, branch.id);
    const p = await product(o.token, { name: 'Haircut', kind: 'service', salePriceMinor: 20_000, taxRate: 0 });
    const sell = (key: string) => api().post('/api/v1/sales').set(h).set('Idempotency-Key', key).send({ branchId: branch.id, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 20_000 }] });
    const sale = await sell('heading-1');
    expect(sale.status).toBe(201);
    const page = async () => (await api().get(`/api/v1/print/sales/${sale.body.id}`).set(h)).body.seller as { gstin?: string; address: { line1?: string; city?: string } };
    const receipt = async (id: string = sale.body.id) => Buffer.from((await api().get(`/api/v1/print/sales/${id}/escpos`).set(h)).body.bytes as string, 'base64').toString('latin1');

    expect((await page()).address).toMatchObject({ line1: '14, Bazaar Street', city });
    expect(await receipt()).toContain('14, Bazaar Street');
    expect(await receipt()).toContain('INVOICE');
    expect(await receipt()).not.toContain('TAX INVOICE');

    expect((await api().patch('/api/v1/organization').set(h).send({ gstin: '33AAKCA1234F1Z5' })).status).toBe(200);
    expect(await receipt((await sell('heading-2')).body.id)).toContain('TAX INVOICE');
    // The bill made before the registration does not become a tax invoice by printing it again.
    expect(await receipt()).not.toContain('TAX INVOICE');
    expect((await page()).gstin).toBeUndefined();

    // A branch in another city keeps its own address, even without a street.
    expect((await api().patch(`/api/v1/branches/${branch.id}`).set(h).send({ address: { city: 'Salem', state: 'Tamil Nadu' } })).status).toBe(200);
    const other = (await page()).address;
    expect(other.city).toBe('Salem');
    expect(other.line1).toBeUndefined();
  });
});
