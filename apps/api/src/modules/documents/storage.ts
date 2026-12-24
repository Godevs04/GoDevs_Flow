/**
 * Document storage behind a small adapter interface: local disk (default) or S3-compatible object
 * storage (`DOCUMENT_STORAGE=s3`: AWS S3, MinIO, Cloudflare R2, DigitalOcean Spaces…). Keys are generated here (tenant id + random 128-bit name, no extension and
 * no user input), so a filename can never steer the path, and files live outside any static folder.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { config } from '../../config';

export interface StorageAdapter {
  readonly kind: string;
  put(key: string, data: Buffer): Promise<void>;
  open(key: string): Promise<Readable>;
  exists(key: string): Promise<boolean>;
  /** Deleting a file that is already gone succeeds. */
  remove(key: string): Promise<void>;
}

/** Organisation ids are lowercase UUIDs; keys written before the PostgreSQL move used 24-hex ids and stay readable. */
const ORG_RE = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-f0-9]{24})$/;
const KEY_RE = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-f0-9]{24})\/\d{4}\/[a-f0-9]{32}$/;

export function newStorageKey(organizationId: string) {
  const org = String(organizationId).toLowerCase();
  if (!ORG_RE.test(org)) throw new Error('Invalid organisation id for storage key');
  return `${org}/${new Date().getFullYear()}/${randomBytes(16).toString('hex')}`;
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
  async remove(key: string) {
    await rm(this.path(key), { force: true });
  }
}

/** The part of the S3 client this adapter uses (lets tests pass a fake). */
export interface S3Like {
  send(command: PutObjectCommand | GetObjectCommand | HeadObjectCommand | DeleteObjectCommand): Promise<unknown>;
}

/** S3-compatible storage: private objects under random 128-bit keys, read back as streams (enable default bucket encryption). */
class S3Storage implements StorageAdapter {
  readonly kind = 's3';
  constructor(private readonly client: S3Like, private readonly bucket: string, private readonly prefix = '') {}
  private key(key: string) {
    if (!KEY_RE.test(key)) throw new Error('Invalid storage key');
    return `${this.prefix}${key}`;
  }
  async put(key: string, data: Buffer) {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: this.key(key), Body: data, ContentLength: data.length, ContentType: 'application/octet-stream' }));
  }
  async open(key: string) {
    const out = (await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.key(key) }))) as { Body?: unknown };
    const body = out.Body;
    if (body instanceof Readable) return body;
    if (body && typeof (body as { transformToByteArray?: unknown }).transformToByteArray === 'function') {
      return Readable.from(Buffer.from(await (body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray()));
    }
    throw new Error('Storage returned no data');
  }
  async exists(key: string) {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: this.key(key) }));
      return true;
    } catch (err) {
      const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (e.name === 'NotFound' || e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return false;
      throw err;
    }
  }
  async remove(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.key(key) }));
  }
}

function s3FromEnv(): StorageAdapter {
  if (!config.S3_BUCKET) throw new Error('DOCUMENT_STORAGE=s3 needs S3_BUCKET');
  const client = new S3Client({
    region: config.S3_REGION,
    endpoint: config.S3_ENDPOINT,
    forcePathStyle: config.S3_FORCE_PATH_STYLE === '1',
    // Without explicit keys the SDK's default chain applies (instance/task role, env, profile).
    credentials: config.S3_ACCESS_KEY_ID && config.S3_SECRET_ACCESS_KEY ? { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY } : undefined,
  });
  return new S3Storage(client, config.S3_BUCKET);
}

let adapter: StorageAdapter | null = null;

/**
 * The configured adapter. `DOCUMENT_STORAGE=s3` selects S3; otherwise local disk, where
 * `DOCUMENT_STORAGE_DIR` overrides the default `<repo>/.data/documents` (git-ignored, never served statically).
 * Production does not start without one of the two (see config.ts).
 */
export function storage(): StorageAdapter {
  if (!adapter) {
    if (config.DOCUMENT_STORAGE === 's3') adapter = s3FromEnv();
    else adapter = new LocalDiskStorage(resolve(config.DOCUMENT_STORAGE_DIR || join(process.cwd(), '..', '..', '.data', 'documents')));
  }
  return adapter;
}

/** For tests: point storage at a temporary directory. */
export function useStorage(a: StorageAdapter | null) {
  adapter = a;
}
export { LocalDiskStorage, S3Storage };
