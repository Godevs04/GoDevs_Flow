/**
 * Document storage behind a small adapter interface. Local disk today; an S3 adapter implements the
 * same three calls later. Keys are generated here (tenant id + random 128-bit name, no extension and
 * no user input), so a filename can never steer the path, and files live outside any static folder.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';

export interface StorageAdapter {
  readonly kind: string;
  put(key: string, data: Buffer): Promise<void>;
  open(key: string): Promise<Readable>;
  exists(key: string): Promise<boolean>;
}

const KEY_RE = /^[a-f0-9]{24}\/\d{4}\/[a-f0-9]{32}$/;

export function newStorageKey(organizationId: string) {
  if (!/^[a-f0-9]{24}$/.test(organizationId)) throw new Error('Invalid organisation id for storage key');
  return `${organizationId}/${new Date().getFullYear()}/${randomBytes(16).toString('hex')}`;
}

export const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

class LocalDiskStorage implements StorageAdapter {
  readonly kind = 'local';
  constructor(private readonly root: string) {}
  private path(key: string) {
    if (!KEY_RE.test(key)) throw new Error('Invalid storage key');
    const p = resolve(this.root, ...key.split('/'));
    if (!p.startsWith(this.root + sep)) throw new Error('Storage key escapes the root');
    return p;
  }
  async put(key: string, data: Buffer) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true, mode: 0o700 });
    await writeFile(p, data, { flag: 'wx', mode: 0o600 });
  }
  async open(key: string) {
    return createReadStream(this.path(key));
  }
  async exists(key: string) {
    return stat(this.path(key)).then(() => true, () => false);
  }
}

let adapter: StorageAdapter | null = null;

/** `DOCUMENT_STORAGE_DIR` overrides the default `<repo>/.data/documents` (git-ignored, never served statically). */
export function storage(): StorageAdapter {
  if (!adapter) {
    const root = resolve(process.env.DOCUMENT_STORAGE_DIR || join(process.cwd(), '..', '..', '.data', 'documents'));
    adapter = new LocalDiskStorage(root);
  }
  return adapter;
}

/** For tests: point storage at a temporary directory. */
export function useStorage(a: StorageAdapter | null) {
  adapter = a;
}
export { LocalDiskStorage };
