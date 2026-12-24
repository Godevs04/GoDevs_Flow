import express, { type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../../lib/errors';
import { Turns } from '../../lib/turns';
import { MAX_UPLOAD_BYTES, sniff } from './sniff';

/** An upload is held in memory until it is stored: at 10 MB each, a small server has room for only so many. */
const uploads = new Turns({ total: 12, each: 4 });

/** Raw-body upload (the file is the request body); the declared type is the Content-Type header. */
export async function rawUpload(req: Request, res: Response, next: NextFunction) {
  await uploads.take(req, res);
  express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES })(req, res, (err?: unknown) => {
    if (err) {
      const e = err as { type?: string };
      return next(new AppError('VALIDATION_FAILED', e.type === 'entity.too.large' ? `Files can be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB` : 'Could not read the upload'));
    }
    next();
  });
}

export function fileFromRequest(req: Request) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new AppError('VALIDATION_FAILED', 'Choose a file to upload');
  let raw: string;
  try {
    raw = decodeURIComponent(req.get('x-file-name') ?? '');
  } catch {
    raw = '';
  }
  // Drop control characters and path separators from the client-supplied name.
  const clean = [...raw].filter((ch) => ch.charCodeAt(0) > 0x1f && ch !== '\\' && ch !== '/').join('').trim();
  // A long name is cut before its ending, by which the type is checked.
  const end = clean.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? '';
  const name = [...clean.slice(0, clean.length - end.length)].slice(0, 160 - end.length).join('') + end;
  if (!name) throw new AppError('VALIDATION_FAILED', 'The file needs a name');
  const declared = (req.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  const kind = sniff(req.body as Buffer, declared, name);
  return { data: req.body as Buffer, name, mime: kind.mime };
}
