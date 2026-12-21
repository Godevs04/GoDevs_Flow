import { describe, expect, it } from 'vitest';
import { api } from './helpers';

/** Swagger UI at /api/docs, serving the generated openapi.json (on outside production). */
describe('API docs', () => {
  it('serves the Swagger page, its assets and the OpenAPI document', async () => {
    expect((await api().get('/api/docs')).status).toBe(301);
    const v1 = await api().get('/api/v1/docs');
    expect(v1.status).toBe(301);
    expect(v1.headers.location).toBe('/api/docs/');
    const page = await api().get('/api/docs/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('swagger-ui-bundle.js');
    expect(page.text).not.toMatch(/<script>(?!<\/)/); // no inline script: the normal CSP still applies
    expect((await api().get('/api/docs/swagger-ui-bundle.js')).status).toBe(200);
    expect((await api().get('/api/docs/index.html')).status).toBe(404); // Swagger's own petstore page is not exposed

    const spec = await api().get('/api/docs/openapi.json');
    expect(spec.status).toBe(200);
    const doc = JSON.parse(spec.text) as { openapi: string; paths: Record<string, Record<string, { description: string; security: unknown[]; requestBody?: { content: { 'application/json': { schema: { properties?: object } } } } }>> };
    expect(doc.openapi).toBe('3.1.0');
    const sale = doc.paths['/sales']!.post!;
    expect(sale.description).toContain('pos.sale.create');
    expect(sale.security).toEqual([{ tenantSession: [] }]);
    expect(sale.requestBody!.content['application/json'].schema.properties).toHaveProperty('lines');
    expect(doc.paths['/platform/tenants']!.get!.security).toEqual([{ platformSession: [] }]);
  });
});
