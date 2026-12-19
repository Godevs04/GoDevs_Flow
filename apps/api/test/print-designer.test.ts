import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, useDatabase } from './helpers';

useDatabase();

describe('invoice designer: column order and document types', () => {
  it('saves the item-column order in a new template version and ships starters for every document type', async () => {
    const o = await businessOrg();
    const list = await api().get('/api/v1/print/templates').set(auth(o.token));
    const types = new Set(list.body.items.map((t: { docType: string }) => t.docType));
    for (const t of ['sales_invoice', 'credit_note', 'purchase_order', 'kot', 'quotation', 'delivery_challan', 'receipt']) expect(types.has(t)).toBe(true);

    const a4 = list.body.items.find((t: { name: string }) => t.name === 'A4 tax invoice');
    expect(a4.settings.columnOrder[0]).toBe('sno');
    const order = ['sno', 'item', 'qty', 'rate', 'amount', 'hsn', 'mrp', 'discount', 'taxRate', 'taxAmount'];
    const saved = await api().put(`/api/v1/print/templates/${a4._id}`).set(auth(o.token)).send({ name: a4.name, paper: a4.paper, settings: { ...a4.settings, columnOrder: order } });
    expect(saved.status).toBe(200);
    expect(saved.body.version).toBe(2);
    expect(saved.body.settings.columnOrder).toEqual(order);

    // Unknown keys are dropped and missing ones appended, so a bad order can never hide a column.
    const repaired = await api().put(`/api/v1/print/templates/${a4._id}`).set(auth(o.token)).send({ name: a4.name, paper: a4.paper, settings: { ...a4.settings, columnOrder: ['amount', 'bogus', 'amount', 'item'] } });
    expect(repaired.status).toBe(200);
    expect(repaired.body.settings.columnOrder.slice(0, 2)).toEqual(['amount', 'item']);
    expect(repaired.body.settings.columnOrder).toHaveLength(10);

    const detail = await api().get(`/api/v1/print/templates/${a4._id}`).set(auth(o.token));
    expect(detail.body.versions.map((v: { version: number }) => v.version)).toEqual([3, 2, 1]);

    // A delivery challan template carries no prices by default.
    const dc = list.body.items.find((t: { docType: string }) => t.docType === 'delivery_challan');
    expect(dc.settings.header.title).toBe('Delivery Challan');
    expect(dc.settings.columns.rate).toBe(false);
    const created = await api().post('/api/v1/print/templates').set(auth(o.token)).send({ name: 'Challan copy', docType: 'delivery_challan', paper: dc.paper, settings: dc.settings });
    expect(created.status).toBe(201);
    expect((await api().post('/api/v1/print/templates').set(auth(o.token)).send({ name: 'Bad', docType: 'gate_pass', paper: dc.paper, settings: dc.settings })).status).toBe(422);

    // Another organisation cannot read or change it.
    const other = await businessOrg();
    expect((await api().get(`/api/v1/print/templates/${a4._id}`).set(auth(other.token))).status).toBe(404);
  });
});
