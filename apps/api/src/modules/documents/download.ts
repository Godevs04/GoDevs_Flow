import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { Turns } from '../../lib/turns';
import { log } from './storage';

/** Always a download, never shown by the browser itself: a file from a stranger must not run on our address. */
export function setDownloadHeaders(res: Response, f: { name: string; mime?: string | null; sizeBytes?: number | null }) {
  res.set({
    'Content-Type': f.mime ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox",
    'Content-Disposition': `attachment; filename="${f.name.replace(/[^\w.\- ]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    ...(f.sizeBytes != null ? { 'Content-Length': String(f.sizeBytes) } : {}),
  });
}

/** Fewer than the connections to the bucket, so that slow readers can never use up all of them. */
const downloads = new Turns({ total: 40, each: 8 });
export const downloadTurn = (req: Request, res: Response) => downloads.take(req, res);

/** The largest file at about 35 KB a second. Whoever reads more slowly holds a place that others need. */
const LONGEST_MS = 5 * 60_000;

/**
 * Sends a stored file. `pipeline` also ends the read when the person leaves half way. With `pipe`, each such download kept
 * its connection to the bucket; after 50 of them no file could be read or saved until the API was restarted.
 */
export async function sendStream(res: Response, file: Readable) {
  // Once the answer has begun, a failure can only end it: the browser sees an incomplete file, not a wrong one.
  await pipeline(file, res, { signal: AbortSignal.timeout(LONGEST_MS) }).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') log.error({ name: err.name, code: err.code, reason: err.message }, 'a download broke off');
  });
}
