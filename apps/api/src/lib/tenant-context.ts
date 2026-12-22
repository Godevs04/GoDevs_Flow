import { AsyncLocalStorage } from 'node:async_hooks';

export interface TenantContext {
  /** UUID of the organisation every query in this context is confined to. */
  organizationId: string;
}

/** The open interactive transaction (a Prisma transaction client) and its post-commit work. */
export interface TxState {
  client: unknown;
  afterCommit: (() => unknown)[];
}

interface Store {
  tenant?: TenantContext;
  /** Explicit, reviewed opt-out for platform jobs, sign-in lookups, seeds and migrations. */
  bypass?: string;
  tx?: TxState;
}

const als = new AsyncLocalStorage<Store>();

/** Runs `fn` inside the tenant context (and outside any transaction of the caller). */
export function runWithTenant<T>(tenant: TenantContext, fn: () => T | PromiseLike<T>): Promise<Awaited<T>> {
  return als.run({ tenant }, async () => await fn()) as Promise<Awaited<T>>;
}

/**
 * Runs `fn` with tenant enforcement disabled (row-level security included). `reason` is required so
 * every bypass is searchable in code review (grep `withoutTenant(`).
 */
export function withoutTenant<T>(reason: string, fn: () => T | PromiseLike<T>): Promise<Awaited<T>> {
  return als.run({ bypass: reason }, async () => await fn()) as Promise<Awaited<T>>;
}

export function currentTenant(): TenantContext | undefined {
  return als.getStore()?.tenant;
}

/** The current tenant, for raw SQL that must filter on "organizationId"; throws outside a tenant context. */
export function requireTenant(): TenantContext {
  const t = als.getStore()?.tenant;
  if (!t) throw new Error('No tenant in context');
  return t;
}

export function isBypassed(): boolean {
  return Boolean(als.getStore()?.bypass);
}

export function currentTx(): TxState | undefined {
  return als.getStore()?.tx;
}

/** Used by inTransaction: runs `fn` with the transaction bound, keeping the tenant or bypass. */
export function runInTx<T>(tx: TxState, fn: () => Promise<T>): Promise<T> {
  return als.run({ ...als.getStore(), tx }, fn);
}

/**
 * Runs `fn` with no tenant context and no bypass, as a fresh job would on another instance.
 * Used by the in-process job runner so a job never inherits the tenant of the request that queued it.
 */
export function outsideContext<T>(fn: () => T): T {
  return als.exit(fn);
}
