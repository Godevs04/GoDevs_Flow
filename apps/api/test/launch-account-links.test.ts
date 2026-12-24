/** Links by email: confirming an address and choosing a new password. */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { db } from '../src/db/client';
import { runWithTenant, withoutTenant } from '../src/lib/tenant-context';
import { setDeliveryAdapter } from '../src/modules/customization/delivery.adapters';
import { api, auth, login, PASSWORD, registerOrg, roleId, useDatabase } from './helpers';

useDatabase();

interface Mail { to: string; title: string; body?: string; link?: string }
let mails: Mail[] = [];
const settings = config as { APP_PUBLIC_URL?: string };
beforeEach(() => {
  mails = [];
  settings.APP_PUBLIC_URL = 'https://godevsflow.com';
  setDeliveryAdapter('email', { channel: 'email', name: 'test', configured: true, send: async (to, m) => { mails.push({ to, ...m }); return {}; } });
});
afterEach(() => { setDeliveryAdapter('email', null); settings.APP_PUBLIC_URL = undefined; });

const post = (path: string, body: object = {}, token?: string) => api().post(`/api/v1/auth/${path}`).set(token ? auth(token) : {}).send(body);
const to = (email: string, title: RegExp) => mails.filter((m) => m.to === email && title.test(m.title));
const mail = (email: string, title: RegExp, n = 1) => vi.waitFor(() => { const m = to(email, title); expect(m).toHaveLength(n); return m.at(-1)!; });
const tokenOf = (m: Mail) => m.link!.split('#token=')[1]!;
const settle = () => new Promise((r) => setTimeout(r, 150));
const NEW = 'Another-horse-77';
const RESET = /new GoDevsFlow password/;
const CONFIRM = /Confirm your email/;
const resetLink = async (email: string, n = 1) => { expect((await post('forgot-password', { email })).status).toBe(202); return tokenOf(await mail(email, RESET, n)); };
const me = async (token: string) => (await api().get('/api/v1/auth/me').set(auth(token))).body;

describe('confirming an address', () => {
  it('is asked after registering and done by the link, also when it is opened twice at once', async () => {
    const o = await registerOrg();
    expect(o.session.confirmEmail).toBe(true);
    const m = await mail(o.email, CONFIRM);
    expect(m.link).toMatch(/^https:\/\/godevsflow\.com\/verify-email#token=[\w-]{40,}$/);
    const answers = await Promise.all([post('verify-email', { token: tokenOf(m) }), post('verify-email', { token: tokenOf(m) })]);
    expect(answers.map((r) => r.status)).toEqual([200, 200]);
    expect((await me(o.token)).confirmEmail).toBe(false);
    expect((await post('verify-email/send', {}, o.token)).body).toEqual({ status: 'confirmed' });
  });

  it('refuses a link that is wrong, expired, for a new password, or for an address the person no longer has', async () => {
    const o = await registerOrg();
    const token = tokenOf(await mail(o.email, CONFIRM));
    expect((await post('verify-email', { token: 'x'.repeat(43) })).status).toBe(409);
    expect((await post('verify-email', { token: await resetLink(o.email) })).status).toBe(409);
    const change = (data: object) => runWithTenant({ organizationId: o.orgId }, () => db().accountToken.updateMany({ where: { kind: 'verify_email' }, data }));
    await change({ expiresAt: new Date(Date.now() - 1000) });
    expect((await post('verify-email', { token })).status).toBe(409);
    await change({ expiresAt: new Date(Date.now() + 60_000), email: 'old@example.test' });
    expect((await post('verify-email', { token })).status).toBe(409);
    expect((await me(o.token)).confirmEmail).toBe(true);
  });

  it('is limited to three messages an hour, and is not asked of staff', async () => {
    const o = await registerOrg();
    expect((await post('verify-email/send', {}, o.token)).status).toBe(202);
    expect((await post('verify-email/send', {}, o.token)).status).toBe(202);
    expect((await post('verify-email/send', {}, o.token)).status).toBe(429);
    expect((await post('verify-email/send')).status).toBe(401);
    const email = `till-${randomUUID().slice(0, 6)}@example.test`;
    const made = await api().post('/api/v1/users').set(auth(o.token)).send({ name: 'Till', email, password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: true } });
    expect(made.status).toBe(201);
    expect((await me(await login(email))).confirmEmail).toBe(false);
  });
});

describe('a new password', () => {
  it('ends the old password, a lock and every session, works once, and is told to the person', async () => {
    const o = await registerOrg();
    for (let i = 0; i < 5; i++) await post('login', { email: o.email, password: 'wrong-password-1' });
    expect((await post('login', { email: o.email, password: PASSWORD })).status).toBe(429);
    const first = await resetLink(o.email);
    const second = await resetLink(o.email, 2);
    // A password that is refused does not use up the link.
    expect((await post('reset-password', { token: second, password: 'short' })).status).toBe(422);
    const both = await Promise.all([post('reset-password', { token: second, password: NEW }), post('reset-password', { token: second, password: 'Third-horse-99' })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const password = both[0]!.status === 200 ? NEW : 'Third-horse-99';
    expect((await post('reset-password', { token: first, password: NEW })).status).toBe(409);
    expect((await api().get('/api/v1/auth/me').set(auth(o.token))).status).toBe(401);
    expect((await api().post('/api/v1/auth/refresh').set('x-gdf-client', 'web').set('cookie', o.cookie.join('; '))).status).toBe(401);
    expect((await post('login', { email: o.email, password: PASSWORD })).status).toBe(401);
    const session = await me(await login(o.email, password));
    expect(session.confirmEmail).toBe(false);
    await mail(o.email, /password was changed/);
  });

  it('gives the same answer for an unknown address and stores no link in readable form', async () => {
    const o = await registerOrg();
    const [known, unknown] = [await post('forgot-password', { email: o.email.toUpperCase() }), await post('forgot-password', { email: 'nobody@example.test' })];
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
    const token = tokenOf(await mail(o.email, RESET));
    await settle();
    expect(mails.filter((m) => m.to === 'nobody@example.test')).toEqual([]);
    const rows = await withoutTenant('test', () => db().accountToken.findMany());
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('changes only the business it was sent for when one address belongs to two', async () => {
    const email = `two-${randomUUID().slice(0, 6)}@example.test`;
    const [a] = [await registerOrg({ email, name: 'Shop A' }), await registerOrg({ email, name: 'Shop B' })];
    // Only a confirmed address is told the names.
    await withoutTenant('test', () => db().user.updateMany({ where: { email }, data: { emailVerifiedAt: new Date() } }));
    await post('forgot-password', { email });
    await mail(email, RESET, 2);
    const m = to(email, RESET).find((x) => x.body!.includes('Shop A'))!;
    expect((await post('reset-password', { token: tokenOf(m), password: NEW })).status).toBe(200);
    expect(await login(email, NEW)).toBeTruthy();
    expect((await post('login', { email, password: NEW, organizationSlug: a.session.organization.slug })).status).toBe(200);
    // The other business still has its own password.
    const other = await post('login', { email, password: PASSWORD });
    expect(other.body.session.organization.name).toBe('Shop B');
  });

  it('sends nothing to a person who was switched off, and at most three messages an hour', async () => {
    const o = await registerOrg();
    for (let i = 0; i < 5; i++) await post('forgot-password', { email: o.email });
    await mail(o.email, RESET, 3);
    await settle();
    expect(to(o.email, RESET)).toHaveLength(3);
    const token = tokenOf(to(o.email, RESET)[0]!);
    await runWithTenant({ organizationId: o.orgId }, () => db().user.updateMany({ data: { status: 'disabled' } }));
    expect((await post('reset-password', { token, password: NEW })).status).toBe(409);
  });

  it('cannot be used by another business to see or make links', async () => {
    const [a, b] = [await registerOrg(), await registerOrg()];
    const seen = await runWithTenant({ organizationId: a.orgId }, () => db().accountToken.findMany());
    expect(seen.map((t) => t.organizationId)).toEqual([a.orgId]);
    await expect(runWithTenant({ organizationId: b.orgId }, () => db().accountToken.count({ where: { organizationId: a.orgId } }))).rejects.toThrow(/another organisation/);
  });
});

describe('without a mail account', () => {
  it('says so, asks nobody to confirm, and still lets a business register', async () => {
    setDeliveryAdapter('email', null);
    const o = await registerOrg();
    expect(o.session.confirmEmail).toBe(false);
    expect((await post('forgot-password', { email: o.email })).status).toBe(409);
    expect((await post('verify-email/send', {}, o.token)).status).toBe(409);
    // A mail account alone is not enough: the link must lead somewhere.
    setDeliveryAdapter('email', { channel: 'email', name: 'test', configured: true, send: async () => ({}) });
    settings.APP_PUBLIC_URL = undefined;
    expect((await post('forgot-password', { email: o.email })).status).toBe(409);
  });
});
