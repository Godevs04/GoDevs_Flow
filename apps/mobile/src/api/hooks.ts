import * as Crypto from 'expo-crypto';
import { QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { onTenantChange, useSession } from '@/session/store';
import { api, ApiError, type Query } from './client';
import type { Page } from './types';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      // Reads only, and only when trying again could help.
      retry: (n, e) => n < 2 && e instanceof ApiError && (e.status >= 500 || e.code === 'TIMEOUT' || e.code === 'NETWORK'),
    },
    mutations: { retry: false },
  },
});
onTenantChange(() => queryClient.clear());

/** Every key starts with organisation, user and branch, so one context can never read another's cache. */
export function useScope() {
  const org = useSession((s) => s.session?.organization.id);
  const user = useSession((s) => s.session?.user.id);
  const branchId = useSession((s) => s.branchId);
  return { key: [org, user, branchId] as const, branchId, ready: !!org };
}

/**
 * Keeps the last result on screen while a filter or search changes, but only within the same organisation,
 * user and branch. After a switch the old figures must disappear at once.
 */
export const keepWithin = (scope: readonly unknown[]) => <T,>(prev: T | undefined, prevQuery?: { queryKey: readonly unknown[] }) =>
  prevQuery && scope.every((v, i) => prevQuery.queryKey[i] === v) ? prev : undefined;

type Opts = { enabled?: boolean; refetchInterval?: number; keep?: boolean };
export function useApi<T>(path: string, q?: Query, { enabled = true, refetchInterval, keep }: Opts = {}) {
  const { key, ready } = useScope();
  return useQuery({ queryKey: [...key, path, q ?? {}], queryFn: ({ signal }) => api.get<T>(path, q, signal), enabled: enabled && ready, refetchInterval, placeholderData: keep ? keepWithin(key) : undefined });
}

export function useList<T, P extends Page<T> = Page<T>>(path: string, q: Query = {}, enabled = true) {
  const { key, ready } = useScope();
  return useInfiniteQuery({
    queryKey: [...key, path, 'list', q],
    queryFn: ({ pageParam, signal }) => api.get<P>(path, { limit: 30, ...q, page: pageParam }, signal),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.limit < last.total ? last.page + 1 : undefined),
    placeholderData: keepWithin([...key, path]),
    enabled: enabled && ready,
  });
}

/** A report. The one with a row for every bill comes in pages; `next` says where the following page starts. */
export function useReport<R extends { rows: unknown[]; next?: string | null }>(path: string, q: Query, enabled: boolean, paged: boolean) {
  const { key, ready } = useScope();
  return useInfiniteQuery({
    queryKey: [...key, path, 'report', q],
    queryFn: ({ pageParam, signal }) => api.get<R>(path, paged ? { ...q, limit: 50, cursor: pageParam } : q, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    placeholderData: keepWithin([...key, path]),
    enabled: enabled && ready,
  });
}

/** A write. On success every cached read is refetched when next shown, since one posting touches stock, ledgers and totals. */
export function useWrite<I, O>(fn: (input: I) => Promise<O>, onDone?: (out: O, input: I) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (out, input) => {
      void qc.invalidateQueries();
      onDone?.(out, input);
    },
    // The server may have saved it: show the current state rather than the old one.
    onError: (e) => {
      if (e instanceof ApiError && (e.uncertain || e.status === 409)) void qc.invalidateQueries();
    },
  });
}

/**
 * A create that the server carries out once. Sending the same details again reuses the key, so after a lost reply
 * the server returns the record it already saved. Changed details are a new request and get a new key.
 */
export function usePostOnce<O>(path: string, onDone?: (out: O) => void) {
  const last = useRef<{ request: string; key: string } | null>(null);
  return useWrite((body: object) => {
    const request = JSON.stringify([path, body]);
    if (last.current?.request !== request) last.current = { request, key: Crypto.randomUUID() };
    return api.post<O>(path, body, { 'idempotency-key': last.current.key });
  }, (out) => {
    last.current = null;
    onDone?.(out);
  });
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, set] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => set(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** The same for `usePostOnce`: sending unchanged details again is safe. */
export const postOnceError = (e: unknown) =>
  e instanceof ApiError && e.uncertain
    ? 'No reply from the server, so this may already be saved. You can safely send it again as it is. If you change anything, check the list first.'
    : writeError(e);

/** What to tell someone when a write without duplicate protection got no reply. */
export const writeError = (e: unknown) =>
  e instanceof ApiError && e.uncertain
    ? 'No reply from the server, so this may already be saved. Check the list before trying again.'
    : e instanceof Error ? e.message : 'Something went wrong';
