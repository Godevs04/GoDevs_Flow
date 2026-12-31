import { API_ORIGIN, tenantApi } from '../../../lib/api';

/** A background job the signed-in user started (exports and similar). */
export interface JobRun {
  id: string;
  type: string;
  label: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  progress: number;
  /** What it was started with. */
  input?: { kind?: string; params?: ExportParams };
  summary: string | null;
  rows: number | null;
  file: { filename: string; sizeBytes: number; expired: boolean } | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  expiresAt: string | null;
}

export interface ExportParams { from?: string; to?: string; branchId?: string }

export const isActive = (r: Pick<JobRun, 'status'>) => r.status === 'queued' || r.status === 'running';

export function startExport(kind: string, params: ExportParams) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as ExportParams;
  return tenantApi.post<JobRun>('/exports', { kind, params: clean });
}

export const getRun = (id: string) => tenantApi.get<JobRun>(`/job-runs/${id}`);
export const listRuns = () => tenantApi.get<{ items: JobRun[] }>('/job-runs', { limit: 10 });

/** Asks for a 5-minute signed link and lets the browser download the result. */
export async function downloadRun(id: string) {
  const { url } = await tenantApi.post<{ url: string }>(`/job-runs/${id}/link`, {});
  const a = document.createElement('a');
  a.href = API_ORIGIN + url;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export const fileSize = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
