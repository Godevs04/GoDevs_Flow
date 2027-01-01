import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { inTransaction, Prisma, rawQuery } from '../db/client';

export const idemKey = (req: Request) => req.get('idempotency-key')?.slice(0, 80) || undefined;

/**
 * Runs `create` once per `Idempotency-Key`. A repeat of the request finds the first record and returns it instead.
 * `find` must look up by `idempotencyKey`: inside the transaction that lookup also makes simultaneous repeats wait
 * (see lockIdempotencyKey). Skip audit entries and events when `replayed`; the first request made them.
 */
export async function once<T>(req: Request, find: (key: string) => Promise<T | null>, create: (key: string | undefined) => Promise<T>, opts: { /** For long work, such as a whole file. */ timeoutMs?: number } = {}): Promise<{ row: T; replayed: boolean }> {
  return inTransaction(async () => {
    const key = idemKey(req);
    const found = key ? await find(key) : null;
    return found ? { row: found, replayed: true } : { row: await create(key), replayed: false };
  }, opts);
}

/**
 * For records without an `idempotencyKey` column: the record's id is made from the key, so a repeat finds the first
 * record by its id. Call it inside `once`; simultaneous repeats wait here, as they do in the lookup by key.
 */
export async function idFromKey(model: string, organizationId: string, key: string): Promise<string> {
  const name = `${model}:${organizationId}:${key}`;
  await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${name}, 0))::text`);
  const h = createHash('sha256').update(name).digest('hex');
  // A version 8 UUID, the form set aside for ids a program derives itself.
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
