/**
 * Document storage behind a small adapter interface: local disk (default) or S3-compatible object
 * storage (`DOCUMENT_STORAGE=s3`). Ours is Sevalla's bucket, which is Cloudflare R2; the client library is Amazon's, the store is not. Keys are generated here (tenant id + random 128-bit name, no extension and
 * no user input), so a filename can never steer the path, and files live outside any static folder.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, type S3ClientConfig } from '@aws-sdk/client-s3';
import pino from 'pino';
import { config } from '../../config';
import { AppError, notFound } from '../../lib/errors';

export const log = pino({ name: 'storage', level: config.isTest ? 'silent' : config.LOG_LEVEL });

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
    // Opened here, so that a missing file is known before an answer has begun.
    return (await open(this.path(key))).createReadStream();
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
  send(command: PutObjectCommand | GetObjectCommand | HeadObjectCommand | DeleteObjectCommand, options?: { abortSignal: AbortSignal }): Promise<unknown>;
}

/** The longest one step may take, retries included. Shorter than a phone waits (20 s), so people read an answer. */
const STEP_MS = 15_000;

/** S3-compatible storage: private objects under random 128-bit keys, read back as streams (enable default bucket encryption). */
class S3Storage implements StorageAdapter {
  readonly kind = 's3';
  constructor(private readonly client: S3Like, private readonly bucket: string, private readonly prefix = '', private readonly stepMs = STEP_MS, /** Its own connections, so that people who read slowly never stop others from saving. */ private readonly reader: S3Like = client) {}
  private key(key: string) {
    if (!KEY_RE.test(key)) throw new Error('Invalid storage key');
    return `${this.prefix}${key}`;
  }
  /** The SDK itself waits without end for a bucket that takes the call and never answers. The time stops with the answer: a download may take longer. */
  private async send(command: Parameters<S3Like['send']>[0], client = this.client) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), this.stepMs);
    try {
      return await client.send(command, { abortSignal: stop.signal });
    } finally {
      clearTimeout(timer);
    }
  }
  async put(key: string, data: Buffer) {
    await this.send(new PutObjectCommand({ Bucket: this.bucket, Key: this.key(key), Body: data, ContentLength: data.length, ContentType: 'application/octet-stream' }));
  }
  async open(key: string) {
    const out = (await this.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.key(key) }), this.reader)) as { Body?: unknown };
    const body = out.Body;
    if (body instanceof Readable) return body;
    if (body && typeof (body as { transformToByteArray?: unknown }).transformToByteArray === 'function') {
      return Readable.from(Buffer.from(await (body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray()));
    }
    throw new Error('Storage returned no data');
  }
  async exists(key: string) {
    try {
      await this.send(new HeadObjectCommand({ Bucket: this.bucket, Key: this.key(key) }));
      return true;
    } catch (err) {
      const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (e.name === 'NotFound' || e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return false;
      throw err;
    }
  }
  async remove(key: string) {
    await this.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.key(key) }));
  }
}

/** Stands in for a bucket whose address was not entered. */
class NoAddress implements StorageAdapter {
  readonly kind = 'none';
  private async refuse(): Promise<never> {
    throw Object.assign(new Error('S3_ENDPOINT is not set'), { name: 'NoAddress' });
  }
  put() { return this.refuse(); }
  open() { return this.refuse(); }
  exists() { return this.refuse(); }
  remove() { return this.refuse(); }
}

/** What to look at when the bucket refuses, for the log. Names of settings only, never their values. */
const LOOK_AT: Record<string, string> = {
  NoAddress: 'S3_ENDPOINT is missing: enter the address from the Settings page of the bucket in Sevalla',
  InvalidAccessKeyId: 'S3_ACCESS_KEY_ID is not known to the bucket',
  InvalidArgument: 'S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY may be exchanged: the shorter one is the ID',
  SignatureDoesNotMatch: 'S3_SECRET_ACCESS_KEY does not belong to S3_ACCESS_KEY_ID',
  AccessDenied: 'the keys may not use this bucket: check S3_BUCKET and both keys',
  Unauthorized: 'the keys may not use this bucket: check both keys',
  NoSuchBucket: 'S3_BUCKET is not the name of a bucket at this address',
  InvalidRegionName: 'S3_REGION must be auto',
  ENOTFOUND: 'S3_ENDPOINT names a server that does not exist',
};

type S3Settings = Pick<typeof config, 'S3_BUCKET' | 'S3_REGION' | 'S3_ENDPOINT' | 'S3_FORCE_PATH_STYLE' | 'S3_ACCESS_KEY_ID' | 'S3_SECRET_ACCESS_KEY'>;

/** `requestHandler` and `stepMs` are for tests. */
export function s3FromSettings(s: S3Settings, o: { requestHandler?: S3ClientConfig['requestHandler']; stepMs?: number } = {}): StorageAdapter {
  if (!s.S3_BUCKET) throw new Error('DOCUMENT_STORAGE=s3 needs S3_BUCKET');
  // The client goes to Amazon when it is given no address. Our files do not belong there, so then it is not made at all.
  if (!s.S3_ENDPOINT) return new NoAddress();
  const client = () => new S3Client({
    region: s.S3_REGION,
    endpoint: s.S3_ENDPOINT,
    forcePathStyle: s.S3_FORCE_PATH_STYLE === '1',
    // Without explicit keys the SDK's default chain applies (instance/task role, env, profile).
    credentials: s.S3_ACCESS_KEY_ID && s.S3_SECRET_ACCESS_KEY ? { accessKeyId: s.S3_ACCESS_KEY_ID, secretAccessKey: s.S3_SECRET_ACCESS_KEY } : undefined,
    // As Sevalla advises for its buckets: no extra checksums. The signature already covers the file's SHA-256.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 3,
    // socketTimeout: a download nobody reads any more gives its connection back.
    requestHandler: o.requestHandler ?? { connectionTimeout: 3_000, socketTimeout: 60_000 },
  });
  return new S3Storage(client(), s.S3_BUCKET, '', o.stepMs, client());
}

/** What people read when the bucket or the disk fails. The cause goes to the log. The app answers with this status and message. */
export class StorageUnavailable extends AppError {
  override readonly status = 503;
  constructor() {
    super('INTERNAL', 'File storage is not answering at the moment. Please try again in a few minutes.');
  }
}

/** Turns failures of the store into a clear answer, and logs them without the request, which carries the signature. */
function guarded(a: StorageAdapter): StorageAdapter {
  const run = async <T>(step: string, key: string, work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (err) {
      const e = err as { name?: string; code?: string; message?: string; $metadata?: { httpStatusCode?: number; requestId?: string } };
      const why = { step, key, name: e.name, code: e.code, reason: e.message, status: e.$metadata?.httpStatusCode, requestId: e.$metadata?.requestId, lookAt: LOOK_AT[e.name ?? ''] ?? LOOK_AT[e.code ?? ''] };
      if (step === 'open' && (e.name === 'NoSuchKey' || e.code === 'ENOENT')) {
        log.error(why, 'a stored file is missing');
        throw notFound('File');
      }
      log.error(why, 'file storage failed');
      throw new StorageUnavailable();
    }
  };
  return {
    kind: a.kind,
    put: (key, data) => run('put', key, () => a.put(key, data)).catch((e: unknown) => {
      // An upload that ran out of time may have arrived all the same. Not waited for: the person is waiting.
      a.remove(key).catch(() => undefined);
      throw e;
    }),
    open: (key) => run('open', key, () => a.open(key)),
    exists: (key) => run('exists', key, () => a.exists(key)),
    remove: (key) => run('remove', key, () => a.remove(key)),
  };
}

let adapter: StorageAdapter | null = null;

/**
 * The configured adapter. `DOCUMENT_STORAGE=s3` selects S3; otherwise local disk, where
 * `DOCUMENT_STORAGE_DIR` overrides the default `<repo>/.data/documents` (git-ignored, never served statically).
 * Production does not start without one of the two (see config.ts).
 */
export function storage(): StorageAdapter {
  if (!adapter) {
    if (config.DOCUMENT_STORAGE === 's3') adapter = guarded(s3FromSettings(config));
    else adapter = guarded(new LocalDiskStorage(resolve(config.DOCUMENT_STORAGE_DIR || join(process.cwd(), '..', '..', '.data', 'documents'))));
  }
  return adapter;
}

/** Takes out a file that no record names. Failing is logged with the key and changes nothing for the person: what they did is done, or was refused for another reason. */
export const discard = (key: string) => storage().remove(key).catch(() => undefined);

/** For tests: point storage at a temporary directory. */
export function useStorage(a: StorageAdapter | null) {
  adapter = a && guarded(a);
}
export { LocalDiskStorage, S3Storage };
