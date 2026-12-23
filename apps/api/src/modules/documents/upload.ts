import express, { type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../../lib/errors';
import { MAX_UPLOAD_BYTES, sniff } from './sniff';

/** Raw-body upload (the file is the request body); the declared type is the Content-Type header. */
export function rawUpload(req: Request, res: Response, next: NextFunction) {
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
  const name = [...raw].filter((ch) => ch.charCodeAt(0) > 0x1f && ch !== '\\' && ch !== '/').join('').trim().slice(0, 160);
  if (!name) throw new AppError('VALIDATION_FAILED', 'The file needs a name');
  const declared = (req.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  const kind = sniff(req.body as Buffer, declared, name);
  return { data: req.body as Buffer, name, mime: kind.mime };
}
