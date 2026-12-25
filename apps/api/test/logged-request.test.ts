import { Writable } from 'node:stream';
import express from 'express';
import { pino } from 'pino';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { expect, it } from 'vitest';
import { loggedRequest } from '../src/lib/logged-request';

it('the log names the filters of a request, never what was typed, nor the token of a file', async () => {
  const lines: string[] = [];
  const out = new Writable({ write: (c, _e, done) => { lines.push(String(c)); done(); } });
  const app = express().use(pinoHttp({ logger: pino(out), serializers: { req: loggedRequest } })).use((_q, r) => { r.json({}); });
  await request(app).get('/api/v1/customers?q=98765%2043210&status=ACTIVE');
  await request(app).get('/api/v1/files/secret-token/bill.pdf');
  expect(JSON.parse(lines[0]!).req).toMatchObject({ method: 'GET', url: '/api/v1/customers', query: ['q', 'status'] });
  expect(JSON.parse(lines[1]!).req.url).toBe('/api/v1/files/[link]/bill.pdf');
  expect(lines.join('')).not.toMatch(/98765|43210|secret-token/);
});
