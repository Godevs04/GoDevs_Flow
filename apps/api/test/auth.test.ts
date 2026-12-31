import { describe, expect, it } from 'vitest';
import { sharedDomain } from '../src/lib/auth-tokens';
import { api, auth, login, PASSWORD, registerOrg, useDatabase } from './helpers';

useDatabase();

const refreshCookie = (setCookie: string[] | string | undefined) =>
  ([] as string[]).concat(setCookie ?? []).find((c) => c.startsWith('gdf_rt='))!.split(';')[0]!;

describe('registration', () => {
  it('creates org, default branch, warehouse, system roles and a trial subscription', async () => {
    const { token, session } = await registerOrg({ name: 'Kaveri Textiles' });
    expect(session.organization.name).toBe('Kaveri Textiles');
    expect(session.grants).toEqual(['*']);
    expect(session.subscription).toMatchObject({ status: 'trialing', standing: 'good' });
    expect(session.branches).toHaveLength(1);
    const wh = await api().get('/api/v1/warehouses').set(auth(token));
    expect(wh.body.items).toHaveLength(1);
    const roles = await api().get('/api/v1/roles').set(auth(token));
    expect(roles.body.items.map((r: { key: string }) => r.key)).toContain('cashier');
    const audit = await api().get('/api/v1/audit-logs').set(auth(token));
    expect(audit.body.items.map((a: { action: string }) => a.action)).toContain('organization.registered');
  });

  it('rejects weak passwords and invalid GSTIN with field errors', async () => {
    const res = await api().post('/api/v1/auth/register').send({
      organization: { name: 'Bad', industry: 'retail', gstin: 'XYZ' },
      owner: { name: 'A', email: 'nope', password: 'short' },
    });
    expect(res.status).toBe(422);
    expect(Object.keys(res.body.error.details.fields)).toEqual(expect.arrayContaining(['organization.gstin', 'owner.email', 'owner.password']));
  });
});

describe('login', () => {
  it('logs in with correct credentials and never returns the password hash', async () => {
    const { email } = await registerOrg();
    const res = await api().post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    expect(res.headers['set-cookie']?.[0]).toMatch(/HttpOnly/);
    expect(res.headers['set-cookie']?.[0]).toMatch(/SameSite=Strict/);
  });

  it('returns the same error for unknown email and wrong password', async () => {
    const { email } = await registerOrg();
    const a = await api().post('/api/v1/auth/login').send({ email, password: 'wrong-password-1' });
    const b = await api().post('/api/v1/auth/login').send({ email: 'ghost@example.test', password: 'wrong-password-1' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it('locks the account after 5 failed attempts and audits failures', async () => {
    const { email, token } = await registerOrg();
    for (let i = 0; i < 5; i++) await api().post('/api/v1/auth/login').send({ email, password: 'wrong-password-1' });
    const locked = await api().post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(locked.status).toBe(429);
    const audit = await api().get('/api/v1/audit-logs?action=auth.login_failed').set(auth(token));
    expect(audit.body.items.length).toBe(5);
  });

  it('asks to choose an organisation when one email belongs to two', async () => {
    const { email } = await registerOrg();
    await registerOrg({ email });
    const res = await api().post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(res.status).toBe(409);
    expect(res.body.error.details.organizations).toHaveLength(2);
    const slug = res.body.error.details.organizations[1].slug;
    const ok = await api().post('/api/v1/auth/login').send({ email, password: PASSWORD, organizationSlug: slug });
    expect(ok.status).toBe(200);
  });
});

describe('sessions', () => {
  it('rejects requests without a valid bearer token', async () => {
    expect((await api().get('/api/v1/auth/me')).status).toBe(401);
    expect((await api().get('/api/v1/auth/me').set(auth('garbage'))).status).toBe(401);
  });

  it('requires the client header on refresh (CSRF defence)', async () => {
    const { cookie } = await registerOrg();
    const res = await api().post('/api/v1/auth/refresh').set('Cookie', refreshCookie(cookie));
    expect(res.status).toBe(403);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const { cookie } = await registerOrg();
    const first = refreshCookie(cookie);
    const r1 = await api().post('/api/v1/auth/refresh').set('Cookie', first).set('x-gdf-client', 'web');
    expect(r1.status).toBe(200);
    const second = refreshCookie(r1.headers['set-cookie']);
    expect(second).not.toBe(first);

    // Replay the old token: treated as theft.
    const replay = await api().post('/api/v1/auth/refresh').set('Cookie', first).set('x-gdf-client', 'web');
    expect(replay.status).toBe(401);
    // The legitimate newer token is now revoked too, as is the access token issued with it.
    const after = await api().post('/api/v1/auth/refresh').set('Cookie', second).set('x-gdf-client', 'web');
    expect(after.status).toBe(401);
    expect((await api().get('/api/v1/auth/me').set(auth(r1.body.accessToken))).status).toBe(401);
  });

  it('only one of two concurrent refreshes with the same token succeeds', async () => {
    const { cookie } = await registerOrg();
    const c = refreshCookie(cookie);
    const results = await Promise.all([1, 2].map(() => api().post('/api/v1/auth/refresh').set('Cookie', c).set('x-gdf-client', 'web')));
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('logout revokes the session and its access tokens', async () => {
    const { email } = await registerOrg();
    const res = await api().post('/api/v1/auth/login').send({ email, password: PASSWORD });
    const token = res.body.accessToken;
    const out = await api().post('/api/v1/auth/logout').set('Cookie', refreshCookie(res.headers['set-cookie'])).set('x-gdf-client', 'web');
    expect(out.status).toBe(204);
    expect((await api().get('/api/v1/auth/me').set(auth(token))).status).toBe(401);
  });

  it('disabling a user ends their sessions', async () => {
    const owner = await registerOrg();
    const cashierRole = (await api().get('/api/v1/roles').set(auth(owner.token))).body.items.find((r: { key: string }) => r.key === 'cashier').id;
    const created = await api().post('/api/v1/users').set(auth(owner.token)).send({
      name: 'Ravi', email: `ravi-${Date.now()}@example.test`, password: PASSWORD, roleIds: [cashierRole], branchAccess: { all: true, branchIds: [] },
    });
    expect(created.status).toBe(201);
    const cashierToken = await login(created.body.email);
    expect((await api().get('/api/v1/auth/me').set(auth(cashierToken))).status).toBe(200);
    await api().patch(`/api/v1/users/${created.body.id}`).set(auth(owner.token)).send({ status: 'disabled' });
    expect((await api().get('/api/v1/auth/me').set(auth(cashierToken))).status).toBe(401);
  });
});

describe('the readable mark of a renewal', () => {
  const mark = (h: string[] | string | undefined) => ([] as string[]).concat(h ?? []).find((c) => c.startsWith('gdf_rn='));
  const web = { 'x-gdf-client': 'web', origin: 'https://www.shop.example', host: 'api.shop.example' };

  it('changes with every new refresh cookie, can be read by the website, and is worth nothing', async () => {
    const { email } = await registerOrg();
    const signIn = await api().post('/api/v1/auth/login').set(web).send({ email, password: PASSWORD });
    const first = mark(signIn.headers['set-cookie'])!;
    expect(first).toMatch(/Domain=shop\.example/);
    expect(first).toMatch(/SameSite=Strict/);
    expect(first).not.toMatch(/HttpOnly/);
    const secret = refreshCookie(signIn.headers['set-cookie']);
    expect(first).not.toContain(secret.slice('gdf_rt='.length));
    expect(([] as string[]).concat(signIn.headers['set-cookie']!).find((c) => c.startsWith('gdf_rt='))).toMatch(/HttpOnly/);

    const alone = await api().post('/api/v1/auth/refresh').set(web).set('cookie', first.split(';')[0]!);
    expect(alone.status).toBe(401);

    const again = await api().post('/api/v1/auth/refresh').set(web).set('cookie', secret);
    expect(again.status).toBe(200);
    expect(mark(again.headers['set-cookie'])!.split(';')[0]).not.toBe(first.split(';')[0]);

    // The strict rule stays: a used cookie ends the session, and the mark goes too.
    const used = await api().post('/api/v1/auth/refresh').set(web).set('cookie', secret);
    expect(used.status).toBe(401);
    expect(mark(used.headers['set-cookie'])).toMatch(/^gdf_rn=;.*Domain=shop\.example/);
    const successor = await api().post('/api/v1/auth/refresh').set(web).set('cookie', refreshCookie(again.headers['set-cookie']));
    expect(successor.status).toBe(401);
  });

  it('is shared only between addresses that belong together', () => {
    expect(sharedDomain('api.godevsflow.com', 'www.godevsflow.com')).toBe('godevsflow.com');
    expect(sharedDomain('api.godevsflow.com', 'godevsflow.com')).toBe('godevsflow.com');
    expect(sharedDomain('flow.onrender.com', 'flow.vercel.app')).toBeUndefined();
    expect(sharedDomain('a.com', 'b.com')).toBeUndefined();
    expect(sharedDomain('10.0.0.1', '10.0.0.1')).toBeUndefined();
    expect(sharedDomain('localhost', 'localhost')).toBeUndefined();
  });
});
