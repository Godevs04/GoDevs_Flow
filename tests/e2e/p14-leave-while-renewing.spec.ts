import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, tenantLogin, test } from './fixtures';

/** The website behind a slow line: renewals take three seconds, everything else goes on as usual. */
async function slowLine(target: URL) {
  const server = createServer((q, a) => {
    const send = () => {
      const up = request({ host: target.hostname, port: target.port, path: q.url, method: q.method, headers: q.headers }, (r) => {
        // The server has answered, but the answer is still on its way.
        setTimeout(() => { a.writeHead(r.statusCode ?? 502, r.headers); r.pipe(a); }, q.url?.endsWith('/auth/refresh') ? 3_000 : 0);
      });
      up.on('error', () => a.destroy());
      q.pipe(up);
    };
    send();
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://localhost:${(server.address() as AddressInfo).port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

test('a page left while it renews does not end the session, in one tab or in several', async ({ browser, baseURL }) => {
  test.setTimeout(150_000);
  const line = await slowLine(new URL(baseURL!));
  const context = await browser.newContext({ baseURL: line.url });
  try {
    const page = await context.newPage();
    await tenantLogin(page, 'owner@nilgirifresh.demo');
    const answers: number[] = [];
    context.on('response', (r) => { if (r.url().endsWith('/auth/refresh')) answers.push(r.status()); });
    const inside = async (p: typeof page) => {
      await expect(p.getByRole('navigation', { name: 'Main' }).first()).toBeVisible({ timeout: 40_000 });
      expect(new URL(p.url()).pathname).toMatch(/^\/app/);
    };
    const leave = async (p: typeof page, to: string) => {
      const asked = p.waitForRequest((r) => r.url().endsWith('/auth/refresh'), { timeout: 40_000 });
      await p.goto('/app/customers', { waitUntil: 'commit' });
      await asked;
      await p.waitForTimeout(300);
      await p.goto(to);
    };
    await leave(page, '/app/suppliers');
    await inside(page);
    const other = await context.newPage();
    await Promise.all([leave(page, '/app/products'), other.goto('/app/sales')]);
    await inside(page);
    await inside(other);
    expect(answers.filter((s) => s !== 200)).toEqual([]);
  } finally {
    await context.close();
    line.close();
  }
});
