import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalDiskStorage, useStorage } from '../src/modules/documents/storage';
import { api, auth, businessOrg, login, PASSWORD, roleId, useDatabase } from './helpers';

useDatabase();

let dir = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'gdf-docs-'));
  useStorage(new LocalDiskStorage(dir));
});
afterAll(() => {
  useStorage(null);
  rmSync(dir, { recursive: true, force: true });
});

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const upload = (token: string, query: string, data: Buffer, type: string, name: string) =>
  api().post(`/api/v1/documents?${query}`).set(auth(token)).set('content-type', type).set('x-file-name', encodeURIComponent(name)).send(data);

function filesOnDisk(root: string): string[] {
  return readdirSync(root, { recursive: true }).map(String).filter((p) => statSync(join(root, p)).isFile());
}

async function userWithRole(owner: string, key: string) {
  const email = `${key}-${randomUUID().slice(0, 6)}@example.test`;
  const r = await api().post('/api/v1/users').set(auth(owner)).send({ name: key, email, password: PASSWORD, roleIds: [await roleId(owner, key)], branchAccess: { all: true, branchIds: [] } });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return login(email);
}

describe('documents', () => {
  it('attaches, versions, downloads through a signed link and soft-deletes, with an audit trail', async () => {
    const o = await businessOrg();
    const sup = await api().post('/api/v1/suppliers').set(auth(o.token)).send({ name: 'Kanchi Weavers Co-op' });
    const folder = await api().post('/api/v1/documents/folders').set(auth(o.token)).send({ name: 'Supplier agreements', color: 'emerald' });
    expect(folder.status).toBe(201);

    const up = await upload(o.token, `entityType=supplier&entityId=${sup.body.id}&folderId=${folder.body.id}&title=Rate contract 2026`, PDF, 'application/pdf', 'rate-contract.pdf');
    expect(up.status).toBe(201);
    expect(up.body).toMatchObject({ title: 'Rate contract 2026', entityType: 'supplier', entityLabel: 'Kanchi Weavers Co-op', currentVersion: 1 });
    expect(JSON.stringify(up.body)).not.toContain('storageKey');
    const id = up.body.id as string;
    // stored under a random name, not the uploaded file name
    const files = filesOnDisk(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/\d{4}\/[a-f0-9]{32}$/);

    const v2 = await api().post(`/api/v1/documents/${id}/versions`).set(auth(o.token)).set('content-type', 'text/plain').set('x-file-name', 'rate-contract-signed.txt').send(Buffer.from('Signed copy, rates valid till March 2027\n'));
    expect(v2.status).toBe(201);
    expect(v2.body.currentVersion).toBe(2);
    expect(v2.body.versions).toHaveLength(2);

    const list = await api().get(`/api/v1/documents?entityType=supplier&entityId=${sup.body.id}`).set(auth(o.token));
    expect(list.body.items).toHaveLength(1);

    const link = await api().post(`/api/v1/documents/${id}/link`).set(auth(o.token)).send({ version: 1 });
    expect(link.status).toBe(200);
    expect(link.body.url).toMatch(/^\/api\/v1\/files\//);
    const dl = await api().get(link.body.url).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toBe('application/pdf');
    expect(dl.headers['content-disposition']).toContain('attachment');
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(dl.body as Buffer, PDF)).toBe(0);
    // tampered tokens are rejected (the last character must change the signature's bits, not only its padding)
    const tampered = link.body.url.replace(/.$/, (c: string) => (c === 'A' ? 'Q' : 'A'));
    expect((await api().get(tampered)).status).toBe(404);
    expect((await api().get('/api/v1/files/not-a-token')).status).toBe(404);

    expect((await api().delete(`/api/v1/documents/${id}`).set(auth(o.token))).status).toBe(204);
    expect((await api().get(`/api/v1/documents/${id}`).set(auth(o.token))).status).toBe(404);
    expect((await api().get(link.body.url)).status).toBe(404);
    expect(filesOnDisk(dir).length).toBe(2); // soft delete keeps the bytes

    const trail = await api().get('/api/v1/audit-logs?limit=100').set(auth(o.token));
    const actions = (trail.body.items as { action: string }[]).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['document.uploaded', 'document.version_uploaded', 'document.downloaded', 'document.deleted']));
  });

  it('validates uploads: allow-list, extension and magic bytes', async () => {
    const o = await businessOrg();
    const html = await upload(o.token, '', Buffer.from('<html><script>alert(1)</script></html>'), 'text/html', 'x.html');
    expect(html.status).toBe(422);
    const fakePdf = await upload(o.token, '', Buffer.from('MZ\x90\x00 not really a pdf'), 'application/pdf', 'invoice.pdf');
    expect(fakePdf.status).toBe(422);
    const wrongExt = await upload(o.token, '', PDF, 'application/pdf', 'invoice.exe');
    expect(wrongExt.status).toBe(422);
    const markup = await upload(o.token, '', Buffer.from('<svg onload=alert(1)>'), 'text/plain', 'note.txt');
    expect(markup.status).toBe(422);
    const big = await upload(o.token, '', Buffer.concat([PDF, Buffer.alloc(11 * 1024 * 1024)]), 'application/pdf', 'big.pdf');
    expect(big.status).toBe(422);
    const png = await upload(o.token, '', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), 'image/png', 'stamp.png');
    expect(png.status).toBe(201);
  });

  it('requires access to the parent record and never crosses tenants', async () => {
    const a = await businessOrg();
    const b = await businessOrg();
    const emp = await api().post('/api/v1/employees').set(auth(a.token)).send({ name: 'Meena Sundaram', joinDate: '2024-04-01', designation: 'Weaver', department: 'Production', monthlyCtcMinor: 2_000_000 });
    expect(emp.status).toBe(201);
    const up = await upload(a.token, `entityType=employee&entityId=${emp.body.id}`, PDF, 'application/pdf', 'aadhaar.pdf');
    expect(up.status).toBe(201);

    // another organisation: not found everywhere, and cannot attach to A's employee
    expect((await api().get(`/api/v1/documents/${up.body.id}`).set(auth(b.token))).status).toBe(404);
    expect((await api().post(`/api/v1/documents/${up.body.id}/link`).set(auth(b.token)).send({})).status).toBe(404);
    expect((await api().get('/api/v1/documents').set(auth(b.token))).body.items).toHaveLength(0);
    expect((await upload(b.token, `entityType=employee&entityId=${emp.body.id}`, PDF, 'application/pdf', 'x.pdf')).status).toBe(404);

    // a purchase manager has document permissions but cannot see employees, so employee files are hidden
    const pm = await userWithRole(a.token, 'purchase_manager');
    expect((await api().get(`/api/v1/documents/${up.body.id}`).set(auth(pm))).status).toBe(404);
    expect((await api().get('/api/v1/documents').set(auth(pm))).body.items).toHaveLength(0);
    expect((await api().get(`/api/v1/documents?entityType=employee&entityId=${emp.body.id}`).set(auth(pm))).status).toBe(403);
    // the HR manager can, but cannot delete
    const hr = await userWithRole(a.token, 'hr_manager');
    expect((await api().get(`/api/v1/documents?entityType=employee&entityId=${emp.body.id}`).set(auth(hr))).body.items).toHaveLength(1);
    expect((await api().delete(`/api/v1/documents/${up.body.id}`).set(auth(hr))).status).toBe(403);
    // a cashier has no document permission at all
    const cashier = await userWithRole(a.token, 'cashier');
    expect((await api().get('/api/v1/documents').set(auth(cashier))).status).toBe(403);
  });

  it('counts folder contents by what the user can see (record permission and branch)', async () => {
    const a = await businessOrg();
    const folder = await api().post('/api/v1/documents/folders').set(auth(a.token)).send({ name: 'HR files', color: 'rose' });
    const emp = await api().post('/api/v1/employees').set(auth(a.token)).send({ name: 'Meena Sundaram', joinDate: '2024-04-01', designation: 'Weaver', department: 'Production', monthlyCtcMinor: 2_000_000, branchId: a.branchId });
    expect((await upload(a.token, `entityType=employee&entityId=${emp.body.id}&folderId=${folder.body.id}`, PDF, 'application/pdf', 'offer.pdf')).status).toBe(201);
    expect((await upload(a.token, `entityType=general&folderId=${folder.body.id}&title=Leave policy`, PDF, 'application/pdf', 'policy.pdf')).status).toBe(201);
    const count = async (t: string) => ((await api().get('/api/v1/documents/folders').set(auth(t))).body.items as { id: string; count: number }[]).find((f) => f.id === folder.body.id)!.count;
    expect(await count(a.token)).toBe(2);
    // a purchase manager cannot see employee records: only the general document is counted
    const pm = await userWithRole(a.token, 'purchase_manager');
    expect(await count(pm)).toBe(1);
    // an HR manager limited to another branch does not count the employee file of this branch
    const br = await api().post('/api/v1/branches').set(auth(a.token)).send({ name: 'Madurai', code: 'MDU', address: { city: 'Madurai', state: 'Tamil Nadu' } });
    expect(br.status).toBe(201);
    const email = `hr-${randomUUID().slice(0, 6)}@example.test`;
    expect((await api().post('/api/v1/users').set(auth(a.token)).send({ name: 'HR Madurai', email, password: PASSWORD, roleIds: [await roleId(a.token, 'hr_manager')], branchAccess: { all: false, branchIds: [br.body.id] } })).status).toBe(201);
    expect(await count(await login(email))).toBe(1);
    expect(await count(await userWithRole(a.token, 'hr_manager'))).toBe(2);
  });
});
