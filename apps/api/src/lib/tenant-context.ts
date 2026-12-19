import { AsyncLocalStorage } from 'node:async_hooks';
import type { Types } from 'mongoose';

export interface TenantContext {
  organizationId: Types.ObjectId;
}

interface Store {
  tenant?: TenantContext;
  /** Explicit, reviewed opt-out for platform jobs, seeds and migrations. */
  bypass?: string;
}

const als = new AsyncLocalStorage<Store>();

/**
 * Runs `fn` inside the tenant context. The result is awaited *inside* the context because
 * Mongoose queries are lazy thenables: returning one unawaited would execute it outside.
 */
export function runWithTenant<T>(tenant: TenantContext, fn: () => T | PromiseLike<T>): Promise<Awaited<T>> {
  return als.run({ tenant }, async () => await fn()) as Promise<Awaited<T>>;
}

/**
 * Runs `fn` with tenant enforcement disabled. `reason` is required so every bypass
 * is searchable in code review (grep `withoutTenant(`).
 */
export function withoutTenant<T>(reason: string, fn: () => T | PromiseLike<T>): Promise<Awaited<T>> {
  return als.run({ bypass: reason }, async () => await fn()) as Promise<Awaited<T>>;
}

export function currentTenant(): TenantContext | undefined {
  return als.getStore()?.tenant;
}

export function isBypassed(): boolean {
  return Boolean(als.getStore()?.bypass);
}

/**
 * Runs `fn` with no tenant context and no bypass, as a fresh job would on another instance.
 * Used by the in-process job runner so a job never inherits the tenant of the request that queued it.
 */
export function outsideContext<T>(fn: () => T): T {
  return als.exit(fn);
}
