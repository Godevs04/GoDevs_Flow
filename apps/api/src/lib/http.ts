import type { Request } from 'express';
import { type z } from 'zod';
import { AppError, notFound } from './errors';
import { isUuid } from './list';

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

/** Fields emptied in a `parsePatch` result, as null: they parse to undefined, which Prisma would read as "leave it". */
export const emptied = <K extends string>(input: Partial<Record<K, unknown>>, keys: readonly K[]) =>
  Object.fromEntries(keys.filter((k) => k in input && input[k] === undefined).map((k) => [k, null])) as Partial<Record<K, null>>;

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
export function idParam(req: Request, name = 'id', what = 'Resource'): string {
  const v = req.params[name];
  if (!isUuid(v)) throw notFound(what);
  return v.toLowerCase();
}

export function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export { inTransaction, isDuplicateKey } from '../db/client';
