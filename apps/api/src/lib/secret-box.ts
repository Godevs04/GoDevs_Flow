import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { config } from '../config';

/** Encryption for secrets that must be readable again (authenticator keys). The key lives outside the database. */
const key = (use: string) => Buffer.from(hkdfSync('sha256', config.mfaEncryptionKey, 'godevsflow', use, 32));
const boxKey = key('mfa-secret');
const hashKey = key('mfa-recovery');

/** `owner` is bound in: a value copied to another person's row does not open. */
export function seal(plain: string, owner: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', boxKey, iv).setAAD(Buffer.from(owner));
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), data].map((x) => (typeof x === 'string' ? x : x.toString('base64url'))).join('.');
}

export function open(sealed: string, owner: string): string {
  const [version, iv, tag, data] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unknown secret format');
  const d = createDecipheriv('aes-256-gcm', boxKey, Buffer.from(iv, 'base64url'), { authTagLength: 16 }).setAAD(Buffer.from(owner)).setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
}

/** One-way, and useless without the server's key. */
export const keyedHash = (value: string, owner: string) => createHmac('sha256', hashKey).update(`${owner}:${value}`).digest('base64url');
