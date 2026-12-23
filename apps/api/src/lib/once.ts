import type { Request } from 'express';
import { inTransaction } from '../db/client';

export const idemKey = (req: Request) => req.get('idempotency-key')?.slice(0, 80) || undefined;

/**
 * Runs `create` once per `Idempotency-Key`. A repeat of the request finds the first record and returns it instead.
 * `find` must look up by `idempotencyKey`: inside the transaction that lookup also makes simultaneous repeats wait
 * (see lockIdempotencyKey). Skip audit entries and events when `replayed`; the first request made them.
 */
export async function once<T>(req: Request, find: (key: string) => Promise<T | null>, create: (key: string | undefined) => Promise<T>): Promise<{ row: T; replayed: boolean }> {
  return inTransaction(async () => {
    const key = idemKey(req);
    const found = key ? await find(key) : null;
    return found ? { row: found, replayed: true } : { row: await create(key), replayed: false };
  });
}
