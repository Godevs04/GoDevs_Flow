import type { Request } from 'express';
import mongoose, { Types } from 'mongoose';
import { type z } from 'zod';
import { flushAfterCommit, resetAfterCommit } from './after-commit';
import { AppError, notFound } from './errors';

/** Set only by the OpenAPI generator (scripts/gen-openapi.ts) to see which schema a handler validates with. */
let schemaProbe: ((schema: z.ZodType, input: unknown, partial?: boolean) => void) | null = null;
export function setSchemaProbe(fn: typeof schemaProbe) {
  schemaProbe = fn;
}

/**
 * Parses a PATCH body: validates like `parse`, then keeps only the top-level fields the client sent.
 * Zod 4 still applies `.default()` inside `.partial()`, so without this an edit that omits a field
 * would silently reset it to its default (for example an employee's pay or a vehicle's capacity).
 */
export function parsePatch<T extends z.ZodType>(schema: T, input: unknown): Partial<z.infer<T>> {
  schemaProbe?.(schema, input, true);
  const parsed = parse(schema, input) as Record<string, unknown>;
  const sent = input && typeof input === 'object' ? new Set(Object.keys(input)) : new Set<string>();
  return Object.fromEntries(Object.entries(parsed).filter(([k]) => sent.has(k))) as Partial<z.infer<T>>;
}

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  schemaProbe?.(schema, input);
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

/**
 * Runs `fn` in a MongoDB transaction with automatic retry on transient errors. Work registered with
 * `afterCommit(session, …)` runs once the transaction has committed (and never for an aborted attempt).
 */
export async function inTransaction<T>(fn: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      resetAfterCommit(session);
      result = await fn(session);
    });
    await flushAfterCommit(session);
    return result;
  } finally {
    await session.endSession();
  }
}

export function isDuplicateKey(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: number }).code === 11000;
}
