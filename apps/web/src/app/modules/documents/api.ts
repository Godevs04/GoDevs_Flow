import { API_ORIGIN, ApiError, getAccessToken, refresh, tenantApi } from '../../../lib/api';

export interface DocVersion { version: number; originalName?: string; mime?: string; sizeBytes?: number; uploadedByName?: string; at?: string; sha256?: string }
export interface StoredDoc {
  id: string; title: string; folderId?: string | null; entityType: string; entityId?: string; entityLabel?: string; note?: string;
  currentVersion: number; versions: DocVersion[]; createdAt: string; updatedAt: string;
}
export interface Folder { id: string; name: string; color: string; count: number }

export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.docx,.xlsx';
export const MAX_MB = 10;

export const ENTITY_LABEL: Record<string, string> = {
  general: 'General', invoice: 'Invoice', supplier: 'Supplier', employee: 'Employee', product: 'Product', customer: 'Customer', project: 'Project', online_order: 'Online order', reimbursement: 'Expense claim', purchase_receipt: 'Goods receipt',
};

export function entityLink(type: string, id?: string) {
  if (!id) return null;
  return ({ invoice: `/app/sales/${id}`, supplier: `/app/suppliers/${id}`, employee: `/app/employees/${id}`, product: `/app/products/${id}`, customer: `/app/customers/${id}`, online_order: `/app/online-orders?order=${id}`, reimbursement: `/app/reimbursements?claim=${id}`, purchase_receipt: `/app/purchases/${id}` } as Record<string, string>)[type] ?? null;
}

export const fileSize = (b?: number) => (b == null ? '—' : b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

/** Sends the file as the raw request body (the server sniffs its type); retries once after a token refresh. */
export const uploadFile = (path: string, file: File, query?: Record<string, string | undefined>) => sendFile<StoredDoc>('POST', path, file, query);

export async function sendFile<T>(method: 'POST' | 'PUT', path: string, file: File, query: Record<string, string | undefined> = {}): Promise<T> {
  if (file.size > MAX_MB * 1024 * 1024) throw new ApiError(422, 'VALIDATION_FAILED', `Files can be at most ${MAX_MB} MB`);
  const qs = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => Boolean(e[1])));
  const send = () => fetch(`${API_ORIGIN}/api/v1${path}${qs.size ? `?${qs}` : ''}`, {
    method, credentials: 'include', body: file,
    headers: { 'content-type': file.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name), 'x-gdf-client': 'web', ...(getAccessToken('tenant') ? { authorization: `Bearer ${getAccessToken('tenant')}` } : {}) },
  });
  let res = await send();
  if (res.status === 401 && (await refresh('tenant'))) res = await send();
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error?.code ?? 'NETWORK', body.error?.message ?? 'Upload failed', body.error?.details);
  return body as T;
}

/** Asks for a 5-minute signed link and lets the browser download it. */
export async function downloadDoc(id: string, version?: number) {
  const { url } = await tenantApi.post<{ url: string }>(`/documents/${id}/link`, version ? { version } : {});
  openLink(API_ORIGIN + url);
}

/** Lets the browser download a signed link. */
export function openLink(href: string) {
  const a = document.createElement('a');
  a.href = href;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
