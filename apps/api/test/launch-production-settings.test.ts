/** What a server must be told before the API starts in production. Development and tests need none of it. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { envSchema, productionProblems } from '../src/config';

const complete = {
  DATABASE_URL: 'postgresql://gdf_app:x@db/godevsflow', JWT_SECRET: 'a'.repeat(40), PLATFORM_JWT_SECRET: 'b'.repeat(40), MFA_ENCRYPTION_KEY: 'c'.repeat(40),
  CORS_ORIGINS: 'https://app.example.test', APP_PUBLIC_URL: 'https://app.example.test', TRUST_PROXY: '1', DOCUMENT_STORAGE: 's3', S3_BUCKET: 'files',
};
const problems = (change: Record<string, string | undefined> = {}) => productionProblems({ ...complete, ...change });

describe('settings a production server needs', () => {
  it('accepts a complete set', () => {
    expect(problems()).toEqual([]);
    expect(problems({ DOCUMENT_STORAGE: undefined, S3_BUCKET: undefined, DOCUMENT_STORAGE_DIR: '/srv/documents' })).toEqual([]);
    expect(problems({ TRUST_PROXY: '0' })).toEqual([]); // said on purpose
  });

  it.each(['DATABASE_URL', 'JWT_SECRET', 'PLATFORM_JWT_SECRET', 'MFA_ENCRYPTION_KEY', 'CORS_ORIGINS', 'APP_PUBLIC_URL', 'TRUST_PROXY', 'S3_BUCKET'])('names %s when it is missing', (name) => {
    const found = problems({ [name]: undefined });
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(name);
  });

  it('wants https for the website', () => {
    for (const bad of ['http://localhost:5173', 'http://app.example.test', 'https://app.example.test,http://localhost:5173']) expect(problems({ CORS_ORIGINS: bad }), bad).toHaveLength(1);
    expect(problems({ APP_PUBLIC_URL: 'http://app.example.test' })).toHaveLength(1);
  });

  it('does not keep uploads in a place that is lost with the container', () => {
    for (const DOCUMENT_STORAGE of [undefined, 'local']) expect(problems({ DOCUMENT_STORAGE })[0]).toContain('DOCUMENT_STORAGE_DIR');
  });

  it('wants the address, both keys and the right region of a bucket outside Amazon', () => {
    const r2 = { S3_ENDPOINT: 'https://account.r2.cloudflarestorage.com', S3_REGION: 'auto', S3_ACCESS_KEY_ID: 'id', S3_SECRET_ACCESS_KEY: 'hush-hush' };
    expect(problems(r2)).toEqual([]);
    expect(problems({ ...r2, S3_REGION: 'ap-south-1' })[0]).toContain('S3_REGION');
    expect(problems({ ...r2, S3_REGION: undefined })).toEqual([]);
    expect(envSchema.parse({}).S3_REGION).toBe('auto');
    expect(problems({ S3_ENDPOINT: 'https://s3.ap-south-1.amazonaws.com' })).toEqual([]);
    expect(problems({ S3_ENDPOINT: 'https://amazonaws.com.example.test' })).toHaveLength(1);
    expect(problems({ ...r2, S3_ENDPOINT: 'http://account.r2.cloudflarestorage.com' })[0]).toContain('S3_ENDPOINT');
    const half = problems({ ...r2, S3_ACCESS_KEY_ID: undefined });
    expect(half).toHaveLength(1);
    expect(half[0]).not.toContain('hush');
  });

  it('asks nothing of development', () => {
    expect(envSchema.parse({})).toMatchObject({ NODE_ENV: 'development', TRUST_PROXY: 0, DOCUMENT_STORAGE: 'local' });
  });
});

/** The real module in its own process, with nothing but the given environment. */
describe('starting', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'gdf-config-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const load = (env: Record<string, string>) => {
    const code = "import('./src/config.ts').then(({ config }) => console.log(JSON.stringify([config.isProd, config.corsOrigins])))";
    const r = spawnSync(join(root, 'node_modules/.bin/tsx'), ['-e', code], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: dir, ...env } });
    return { ok: r.status === 0, out: r.stdout, err: r.stderr };
  };

  it('stops in production and names everything that is missing at once', () => {
    const r = load({ NODE_ENV: 'production', JWT_SECRET: '' });
    expect(r.ok).toBe(false);
    for (const name of ['JWT_SECRET', 'DATABASE_URL', 'CORS_ORIGINS', 'APP_PUBLIC_URL', 'TRUST_PROXY', 'DOCUMENT_STORAGE_DIR']) expect(r.err).toContain(name);
  });

  it('starts in production with a complete set, and in development with none', () => {
    const prod = load({ NODE_ENV: 'production', ...complete });
    expect(prod.err).toBe('');
    expect(JSON.parse(prod.out)).toEqual([true, ['https://app.example.test']]);
    expect(JSON.parse(load({}).out)).toEqual([false, ['http://localhost:5173']]);
  });
});

describe('the production start files', () => {
  const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

  it('hold no password and no default for one', () => {
    for (const f of ['docker-compose.prod.yml', 'docker-compose.prod-db.yml']) {
      const used = [...read(f).matchAll(/\$\{(\w*PASSWORD)([^}]*)\}/g)];
      expect(used.length, f).toBeGreaterThan(0);
      for (const [, name, rest] of used) expect(rest, `${f}: ${name}`).toMatch(/^:\?/);
    }
    for (const f of ['api', 'compose', 'ops']) {
      for (const line of read(`infrastructure/production/${f}.env.example`).split('\n')) if (/^\w*(PASSWORD|SECRET|KEY|PASS|URL)\w*=/.test(line) && !line.startsWith('APP_PUBLIC_URL=')) expect(line, f).toMatch(/=$/);
    }
  });

  it('name only settings the API knows', () => {
    const known = new Set(Object.keys(envSchema.shape));
    for (const [, name] of read('infrastructure/production/api.env.example').matchAll(/^(\w+)=/gm)) expect(known, name).toContain(name);
  });
});
