/** A shoe shop signs up: its few answers set up what is there already, and one invited owner can start while the trade is closed. */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { makeInvitation, readInvitation } from '../src/modules/core/trade-invitation';
import { api, auth, createPlatformUser, PASSWORD, useDatabase } from './helpers';
import { get, made, post, type Json } from './pack-kit';

useDatabase();
const mail = () => `s-${randomUUID().slice(0, 8)}@example.test`;
const signUp = (more: Json = {}, email = mail(), industry = 'footwear') => api().post('/api/v1/auth/register').send({ organization: { name: `Shop ${randomUUID().slice(0, 4)}`, industry, city: 'Erode', state: 'Tamil Nadu' }, owner: { name: 'Owner', email, password: PASSWORD }, ...more });
const open = (openIndustries: string[]) => db().platformBillingSettings.upsert({ where: { key: 'default' }, update: { openIndustries }, create: { key: 'default', openIndustries } });
const shopOf = async (r: { status: number; body: Json }) => {
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const t = r.body.accessToken as string;
  return { t, modules: r.body.session.activeModules as string[], places: (await get(t, '/warehouses')).items.map((w: Json) => w.name), sizes: (await get(t, '/settings/business')).tradeConfig.sizeSystem, steps: (await get(t, '/setup/guide')).steps as Json[] };
};
beforeAll(async () => { await db().moduleDefinition.updateMany({ where: { implemented: true }, data: { lifecycle: 'published' } }); });

describe('the answers of a shoe shop', () => {
  beforeAll(() => open(['footwear', 'dairy']));
  it('the simplest shop has one place and no dealer functions; it can switch them on later', async () => {
    const s = await shopOf(await signUp({ setup: {} }));
    expect(s).toMatchObject({ places: ['Main store'], sizes: 'UK' });
    expect(s.modules).toContain('purchasing');
    expect(s.modules).not.toContain('wholesale');
    expect(s.steps.map((x) => x.key)).not.toContain('branches');
    await made(post(s.t, '/modules/wholesale/activate'));
    expect((await get(s.t, '/auth/me')).activeModules).toContain('wholesale');
  });
  it('dealers, a stock room, several shops and EU sizes: the existing parts are set up, nothing beyond the plan', async () => {
    const s = await shopOf(await signUp({ setup: { sells: 'retail_wholesale', shops: 'several', stock: 'stock_room', sizeSystem: 'EU' } }));
    expect(s).toMatchObject({ places: ['Main store', 'Stock room'], sizes: 'EU' });
    expect(s.modules).toContain('wholesale');
    expect((await get(s.t, '/branches')).items).toHaveLength(1);
    expect(s.steps[1]).toMatchObject({ key: 'branches', title: 'Add your other shops', done: false });
    await made(post(s.t, '/branches', { name: 'North', code: 'NOR' }));
    expect((await get(s.t, '/setup/guide')).steps[1]).toMatchObject({ key: 'branches', done: true });
  });
  it('a plan with one stock location gets no second one', async () => {
    const was = (await db().subscriptionPlan.findFirstOrThrow({ where: { code: 'growth' } })).warehousesLimit;
    await db().subscriptionPlan.updateMany({ where: { code: 'growth' }, data: { warehousesLimit: 1 } });
    const s = await shopOf(await signUp({ setup: { stock: 'stock_room' } }));
    await db().subscriptionPlan.updateMany({ where: { code: 'growth' }, data: { warehousesLimit: was } });
    expect(s.places).toEqual(['Main store']);
  });
  it('without answers it is set up as before; another trade ignores what it was not asked; a wrong answer is refused', async () => {
    expect((await shopOf(await signUp())).modules).toContain('wholesale');
    const dairy = await shopOf(await signUp({ setup: { stock: 'stock_room', sizeSystem: 'EU' } }, mail(), 'dairy'));
    expect(dairy).toMatchObject({ places: ['Main store', 'Stock room'], sizes: 'UK' });
    expect((await signUp({ setup: { sells: 'everything' } })).status).toBe(422);
    expect((await signUp({ setup: { plan: 'enterprise' } })).status).toBe(422);
  });
});

describe('an invitation to a closed trade', () => {
  let staff: string;
  const invite = (body: Json, who = staff) => api().post('/api/v1/platform/trade-invitations').set(auth(who)).send(body);
  beforeAll(async () => { await open(['dairy']); staff = await createPlatformUser('super_admin'); });
  it('lets this owner in once, and nobody else', async () => {
    const email = mail();
    const r = await invite({ industry: 'footwear', email: email.toUpperCase(), days: 7 });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const { invitation, path } = r.body;
    expect(path).toBe(`/register?industry=footwear#invitation=${invitation}`);
    expect(Buffer.from(invitation.split('.')[0], 'base64url').toString()).not.toContain(email.split('@')[0]);
    expect((await signUp({}, email)).status).toBe(422);
    const other = await signUp({ invitation });
    expect([other.status, Object.keys(other.body.error.details.fields)]).toEqual([422, ['owner.email']]);
    const s = await shopOf(await signUp({ invitation, setup: { sizeSystem: 'EU' } }, email));
    expect(s.sizes).toBe('EU');
    const again = await signUp({ invitation }, email);
    expect([again.status, again.body.error.message]).toEqual([422, 'This invitation was used already. Sign in to your business instead.']);
    expect((await api().get('/api/v1/public/catalog')).body.industries.map((i: Json) => i.key)).not.toContain('footwear');
    expect(await db().platformAuditLog.count({ where: { action: 'trade.invited' } })).toBe(1);
  });
  it('opens only its own trade, gives no other plan, and cannot be changed or outlive its days', async () => {
    const email = mail();
    const { invitation } = (await invite({ industry: 'footwear', email })).body;
    expect((await signUp({ invitation, planCode: 'enterprise' }, email)).status).toBe(422);
    const [body, sig] = invitation.split('.');
    const forged = Buffer.from(JSON.stringify([...JSON.parse(Buffer.from(body, 'base64url').toString()).slice(0, 1), 4_000_000_000, 'x'])).toString('base64url');
    for (const bad of [`${forged}.${sig}`, `${body}.`, 'x', `${body}.${sig}x`.slice(0, -4)]) expect((await signUp({ invitation: bad }, email)).status, bad).toBe(422);
    const old = makeInvitation('footwear', email, 1, Date.now() - 2 * 86_400_000);
    expect(() => readInvitation(old.invitation, email)).toThrow('has ended');
    expect(readInvitation(invitation, email.toUpperCase())).toBe('footwear');
    await open([]);
    expect((await signUp({ invitation }, email, 'dairy')).status).toBe(422);
    await open(['dairy']);
  });
  it('only a super admin makes one, only for a trade that is closed, for 30 days at most', async () => {
    const good = { industry: 'footwear', email: mail() };
    for (const role of ['operator', 'support'] as const) expect((await invite(good, await createPlatformUser(role))).status).toBe(403);
    expect((await api().post('/api/v1/platform/trade-invitations').send(good)).status).toBe(401);
    const owner = (await signUp({}, mail(), 'retail')).body.accessToken;
    expect((await invite(good, owner)).status).toBe(401);
    expect((await invite({ ...good, industry: 'dairy' })).status).toBe(409);
    expect((await invite({ ...good, industry: 'pharmacy' })).status).toBe(422);
    expect((await invite({ ...good, days: 31 })).status).toBe(422);
  });
});
