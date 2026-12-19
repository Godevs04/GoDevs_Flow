import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConfigKind, CustomEntity, CustomFieldDef, FormConfig, TriggerField } from '@godevsflow/shared/customization';
import { tenantApi } from '../../../lib/api';
import { useCan } from '../../../lib/session';

export interface ConfigDoc<T = unknown> {
  key: string;
  version: number;
  status: 'active' | 'archived';
  data: T;
  updatedAt?: string;
  updatedByName?: string;
  summary?: string;
}

export interface VersionRow<T = unknown> {
  version: number;
  action: 'save' | 'rollback' | 'archive' | 'restore';
  fromVersion?: number;
  note?: string;
  createdAt: string;
  createdByName?: string;
  data: T;
  summary: string;
}

export interface Catalog {
  entities: { key: CustomEntity; label: string }[];
  fieldTypes: string[];
  formFieldTypes: string[];
  patterns: { key: string; label: string }[];
  triggers: { key: string; label: string; module: string; entity: string; blockable: boolean; fields: TriggerField[]; active: boolean }[];
  widgets: { key: string; label: string; description: string; permission: string; module: string; filters: string[]; size: string }[];
  periods: Record<string, string>;
  /** `configured`: the server has a provider for this channel; otherwise deliveries are logged as skipped. */
  channels: Record<string, { label: string; available: boolean; configured?: boolean }>;
  events: { key: string; label: string }[];
  navigation: { path: string; label: string; icon: string; permission: string; moduleId: string; locked: boolean }[];
  roles: { _id: string; name: string; key: string }[];
  users: { _id: string; name: string; email: string }[];
}

export function useCatalog() {
  return useQuery({ queryKey: ['customization', 'catalog'], queryFn: () => tenantApi.get<Catalog>('/customization/catalog'), staleTime: 60_000 });
}

export function useConfigList<T>(kind: ConfigKind) {
  return useQuery({ queryKey: ['customization', kind], queryFn: () => tenantApi.get<{ items: ConfigDoc<T>[] }>(`/customization/${kind}`) });
}

export function useSaveConfig<T>(kind: ConfigKind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { key: string; data: T; expectedVersion?: number; note?: string }) => tenantApi.put<ConfigDoc<T>>(`/customization/${kind}/${v.key}`, { data: v.data, expectedVersion: v.expectedVersion, note: v.note || undefined }),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ['customization', kind] });
      void qc.invalidateQueries({ queryKey: ['customization-versions', kind, v.key] });
      if (kind === 'fields') void qc.invalidateQueries({ queryKey: ['custom-fields', v.key] });
    },
  });
}

/** Field definitions for rendering a record's custom fields (empty list when none are configured). */
export function useCustomFieldDefs(entity: CustomEntity) {
  return useQuery({ queryKey: ['custom-fields', entity], queryFn: () => tenantApi.get<{ fields: CustomFieldDef[] }>(`/custom-fields/${entity}`), staleTime: 60_000, select: (d) => d.fields });
}

/**
 * The `custom` map to send on save: every configured key, with `null` for empty values so clearing a
 * field really clears it. `undefined` when the record type has no custom fields (nothing is sent).
 */
export function customPayload(defs: readonly { key: string }[] | undefined, values: Record<string, unknown> | undefined) {
  if (!defs?.length) return undefined;
  const out: Record<string, unknown> = {};
  for (const d of defs) {
    const v = values?.[d.key];
    out[d.key] = v === undefined || v === '' || (Array.isArray(v) && !v.length) ? null : v;
  }
  return out;
}

export interface WorkflowTask {
  _id: string;
  kind: 'approval' | 'task';
  status: 'pending' | 'approved' | 'rejected' | 'done' | 'superseded';
  workflowKey: string;
  workflowName?: string;
  trigger?: string;
  entity: string;
  entityLabel?: string;
  link?: string;
  summary?: string;
  note?: string;
  assignee?: { kind: 'role' | 'user'; id: string; name?: string };
  escalation?: { afterHours?: number; to?: { kind: string; id: string; name?: string } };
  escalateAt?: string;
  escalatedAt?: string;
  requestedByName?: string;
  decidedByName?: string;
  decidedAt?: string;
  comment?: string;
  createdAt: string;
  canDecide?: boolean;
}

export interface NotificationItem {
  _id: string;
  event?: string;
  title: string;
  body?: string;
  link?: string;
  readAt?: string | null;
  createdAt: string;
  deliveries?: { channel: string; status: string }[];
}

export function useNotifications() {
  const can = useCan();
  return useQuery({
    queryKey: ['notifications'],
    queryFn: () => tenantApi.get<{ items: NotificationItem[]; unread: number }>('/notifications', { limit: 20 }),
    enabled: can('core.notification.view'),
    refetchInterval: 60_000,
  });
}

export interface FormSummary { key: string; version: number; name: string; description?: string; fieldCount: number; submissions: number; lastSubmittedAt?: string | null }
export type FormDef = FormConfig & { key: string; version: number };
