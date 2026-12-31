/** Two-step sign-in for TeamGoDevs staff: nobody reaches the platform console with a password alone. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { hashPassword, signAccessToken } from '../src/lib/auth-tokens';
import { totpAt } from '../src/lib/totp';
import { resetStaffMfa } from '../src/modules/platform/staff-mfa.service';
import { api, auth, PASSWORD, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const P = '/api/v1/platform';
const post = (path: string, body: object, token?: string) => { const r = api().post(P + path).set('x-gdf-client', 'web'); return (token ? r.set(auth(token)) : r).send(body); };
const person = async () => db().platformUser.create({ data: { email: `s-${randomUUID().slice(0, 8)}@teamgodevs.test`, name: 'Staff', role: 'super_admin', passwordHash: await hashPassword(PASSWORD) } });
const signIn = (email: string, password = PASSWORD) => post('/auth/login', { email, password });
const code = (secret: string, step = 0) => totpAt(secret, Math.floor(Date.now() / 30_000) + step);
/** The code of the step before is good only until this half minute ends. Close to its end, wait for the next one. */
async function earlyInStep() {
  const left = 30_000 - (Date.now() % 30_000);
  if (left < 5_000) await new Promise((r) => setTimeout(r, left + 20));
}
async function enrolled() {
  const u = await person();
  const { challenge } = (await signIn(u.email).expect(200)).body;
  const { secret } = (await post('/auth/mfa/setup', { challenge }).expect(200)).body;
  await earlyInStep();
  const done = (await post('/auth/mfa/enable', { challenge, code: code(secret, -1) }).expect(200)).body;
  return { u, secret: secret as string, token: done.accessToken as string, recovery: done.recoveryCodes as string[] };
}
const challengeFor = async (email: string) => (await signIn(email).expect(200)).body.challenge as string;
const row = (id: string) => db().platformUser.findUniqueOrThrow({ where: { id } });

describe('codes', () => {
  it('match the published RFC 6238 test values', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"
    for (const [t, c] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037']] as const) expect(totpAt(secret, Math.floor(t / 30))).toBe(c);
  });
});

describe('sign-in', () => {
  it('gives a password alone nothing but a challenge', async () => {
    const u = await person();
    const r = await signIn(u.email).expect(200);
    expect(r.body).toEqual({ mfa: 'setup', challenge: expect.any(String) });
    expect(r.headers['set-cookie']).toBeUndefined();
    expect((await api().get(`${P}/overview`).set(auth(r.body.challenge))).status).toBe(401);
  });

  it('sets up an authenticator, keeps its secret encrypted and gives ten recovery codes once', async () => {
    const { u, secret, token, recovery } = await enrolled();
    await api().get(`${P}/overview`).set(auth(token)).expect(200);
    expect(new Set(recovery).size).toBe(10);
    const saved = JSON.stringify(await row(u.id));
    expect(saved).not.toContain(secret);
    for (const c of recovery) expect(saved).not.toContain(c.replace('-', ''));
    const again = await signIn(u.email).expect(200);
    expect(again.body.mfa).toBe('code');
    // The password is not enough to replace the authenticator.
    expect((await post('/auth/mfa/setup', { challenge: again.body.challenge })).status).toBe(409);
  });

  it('accepts each code once', async () => {
    const { u, secret } = await enrolled();
    const c = code(secret);
    await post('/auth/mfa/verify', { challenge: await challengeFor(u.email), code: c }).expect(200);
    expect((await post('/auth/mfa/verify', { challenge: await challengeFor(u.email), code: c })).status).toBe(401);
  });

  it('accepts a code only once when two arrive together', async () => {
    const { u, secret } = await enrolled();
    const challenge = await challengeFor(u.email);
    const r = await Promise.all([1, 2, 3].map(() => post('/auth/mfa/verify', { challenge, code: code(secret) })));
    expect(r.filter((x) => x.status === 200)).toHaveLength(1);
  });

  it('accepts each recovery code once', async () => {
    const { u, recovery } = await enrolled();
    const challenge = await challengeFor(u.email);
    const r = await Promise.all([1, 2].map(() => post('/auth/mfa/verify', { challenge, code: recovery[0]!.toLowerCase() })));
    expect(r.map((x) => x.status).sort()).toEqual([200, 401]);
    expect((await row(u.id)).mfaRecoveryHashes).toHaveLength(9);
  });

  it('refuses another person\'s challenge, a forged one, and one from before a password change', async () => {
    const [a, b] = [await enrolled(), await enrolled()];
    expect((await post('/auth/mfa/verify', { challenge: await challengeFor(a.u.email), code: code(b.secret) })).status).toBe(401);
    expect((await post('/auth/mfa/verify', { challenge: b.token, code: code(b.secret) })).status).toBe(401);
    const challenge = await challengeFor(b.u.email);
    await db().platformUser.update({ where: { id: b.u.id }, data: { passwordHash: await hashPassword('Another-pass-77') } });
    expect((await post('/auth/mfa/verify', { challenge, code: code(b.secret) })).status).toBe(401);
  });

  it('locks for 15 minutes after five wrong codes or passwords, even for the right ones', async () => {
    const { u, secret } = await enrolled();
    const challenge = await challengeFor(u.email);
    for (let i = 0; i < 5; i++) expect((await post('/auth/mfa/verify', { challenge, code: '000000' })).status).toBe(401);
    expect((await post('/auth/mfa/verify', { challenge, code: code(secret) })).status).toBe(429);
    expect((await signIn(u.email)).status).toBe(429);
    await db().platformUser.update({ where: { id: u.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
    for (let i = 0; i < 5; i++) expect((await signIn(u.email, 'Wrong-pass-123')).status).toBe(401);
    expect((await signIn(u.email)).status).toBe(429);
  });

  it('does not let a correct password clear the count of wrong codes', async () => {
    const { u } = await enrolled();
    for (let i = 0; i < 5; i++) await post('/auth/mfa/verify', { challenge: await challengeFor(u.email), code: '000000' }).expect(401);
    expect((await signIn(u.email)).status).toBe(429);
  });

  it('ends sessions that were opened with a password only', async () => {
    const u = await person();
    const s = await db().session.create({ data: { subjectType: 'platform', subjectId: u.id, familyId: randomUUID(), refreshHash: randomUUID(), expiresAt: new Date(Date.now() + 86_400_000) } });
    const old = signAccessToken('platform', { sub: u.id, role: u.role, sid: s.id });
    expect((await api().get(`${P}/overview`).set(auth(old))).status).toBe(401);
    const { challenge } = (await signIn(u.email).expect(200)).body;
    const { secret } = (await post('/auth/mfa/setup', { challenge }).expect(200)).body;
    await post('/auth/mfa/enable', { challenge, code: code(secret) }).expect(200);
    expect((await api().get(`${P}/overview`).set(auth(old))).status).toBe(401);
  });
});

describe('recovery', () => {
  it('replaces the recovery codes only with a fresh authenticator code', async () => {
    const { u, secret, token, recovery } = await enrolled();
    expect((await post('/security/recovery-codes', { code: recovery[0] }, token)).status).toBe(422);
    const r = await post('/security/recovery-codes', { code: code(secret) }, token).expect(200);
    expect(r.body.recoveryCodes).toHaveLength(10);
    expect((await post('/auth/mfa/verify', { challenge: await challengeFor(u.email), code: recovery[1] })).status).toBe(401);
  });

  it('lets the server command reset a lost phone, ending sessions and leaving a record', async () => {
    const { u, token } = await enrolled();
    await resetStaffMfa(u.email);
    expect((await api().get(`${P}/overview`).set(auth(token))).status).toBe(401);
    expect((await signIn(u.email).expect(200)).body.mfa).toBe('setup');
    const log: Json[] = await db().platformAuditLog.findMany({ where: { entityId: u.id }, orderBy: { id: 'asc' } });
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['platform.mfa_enabled', 'platform.login', 'platform.mfa_reset']));
    expect(JSON.stringify(log)).not.toMatch(/[A-Z2-7]{32}/);
    await expect(resetStaffMfa('nobody@teamgodevs.test')).rejects.toThrow(/no platform account/i);
  });
});
