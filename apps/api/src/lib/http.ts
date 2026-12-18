import type { Request } from 'express';
import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import { AppError, notFound } from './errors';

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const fields: Record<string, string> = {};
    for (const issue of r.error.issues) {
      const key = issue.path.join('.') || '_';
      fields[key] ??= issue.message;
    }
    throw new AppError('VALIDATION_FAILED', 'Some fields need attention', { fields });
  }
  return r.data;
}

/** Parses an id path param; malformed ids are reported as not found (no oracle). */
export function idParam(req: Request, name = 'id', what = 'Resource'): Types.ObjectId {
  const v = req.params[name];
  if (typeof v !== 'string' || !Types.ObjectId.isValid(v) || String(new Types.ObjectId(v)) !== v.toLowerCase()) throw notFound(what);
  return new Types.ObjectId(v);
}

export function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Runs `fn` in a MongoDB transaction with automatic retry on transient errors. */
export async function inTransaction<T>(fn: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export function isDuplicateKey(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: number }).code === 11000;
}
