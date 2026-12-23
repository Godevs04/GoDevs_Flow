import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { io, type Socket } from 'socket.io-client';
import { API_ORIGIN, ensureAccessToken, tenantApi } from '../../../lib/api';
import { cn as clsx } from '../../../lib/cn';
import { relative } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { toast } from '../../../ui';
import { useNotifications, type NotificationItem } from './api';

/** Live updates: the server pushes `notification` to this user's personal room. Polling remains the fallback. */
function useLiveNotifications(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let socket: Socket | null = null;
    let cancelled = false;
    void (async () => {
      const token = await ensureAccessToken('tenant');
      if (cancelled || !token) return;
      socket = io(API_ORIGIN || location.origin, { path: '/api/v1/realtime', auth: (send) => { void ensureAccessToken('tenant').then((token) => send({ token: token ?? '' })); }, transports: ['websocket', 'polling'] });
      socket.on('notification', (n: NotificationItem) => {
        void qc.invalidateQueries({ queryKey: ['notifications'] });
        void qc.invalidateQueries({ queryKey: ['approvals'] });
        if (n?.title) toast.success(n.title);
      });
    })();
    return () => {
      cancelled = true;
      socket?.disconnect();
    };
  }, [enabled, qc]);
}

export function NotificationBell() {
  const can = useCan();
  const enabled = can('core.notification.view');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const q = useNotifications();
  useLiveNotifications(enabled);
  const readAll = useMutation({ mutationFn: () => tenantApi.post('/notifications/read-all'), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }), onError: (e) => toast.error(e) });
  const readOne = useMutation({ mutationFn: (id: string) => tenantApi.post(`/notifications/${id}/read`), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (setOpen(false), btn.current?.focus());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!enabled) return null;
  const unread = q.data?.unread ?? 0;
  const items = q.data?.items ?? [];
  return (
    <div className="relative">
      <button ref={btn} onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative flex size-9 items-center justify-center rounded-control border border-line text-ink-2 transition-colors hover:bg-sunken hover:text-ink pointer-coarse:size-11">
        <Bell className="size-[18px]" />
        {unread > 0 && <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-2xs font-bold text-white tabular">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />
          <div role="dialog" aria-label="Notifications" className="anim-pop absolute right-0 z-40 mt-1 w-[380px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-panel border border-line bg-solid shadow-[var(--shadow-lift)]">
            <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
              <p className="text-[13.5px] font-semibold">Notifications {unread > 0 && <span className="font-normal text-ink-3">· {unread} unread</span>}</p>
              <button onClick={() => readAll.mutate()} disabled={!unread || readAll.isPending} className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[12px] font-medium text-brand hover:bg-brand-soft disabled:text-ink-3 disabled:hover:bg-transparent">
                <CheckCheck className="size-3.5" /> Mark all read
              </button>
            </div>
            {!items.length ? <p className="px-4 py-10 text-center text-[13px] text-ink-3">You are all caught up. Approvals, tasks and alerts from your workflows show up here.</p> : (
              <ul className="max-h-[420px] divide-y divide-line overflow-y-auto">
                {items.map((n) => (
                  <li key={n.id}>
                    <button onClick={() => { if (!n.readAt) readOne.mutate(n.id); setOpen(false); if (n.link) void navigate(n.link); }}
                      className={clsx('flex w-full gap-2.5 px-3.5 py-2.5 text-left hover:bg-sunken/70', !n.readAt && 'bg-brand-soft/35')}>
                      <span className={clsx('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand')} aria-label={n.readAt ? undefined : 'Unread'} />
                      <span className="min-w-0 flex-1">
                        <span className={clsx('block text-[13px]', !n.readAt && 'font-semibold')}>{n.title}</span>
                        {n.body && <span className="block text-[12px] text-ink-3">{n.body}</span>}
                        <span className="block text-2xs text-ink-3">{relative(n.createdAt)}{deliveryNote(n.deliveries)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const DELIVERY_LABEL: Record<string, string> = { sent: 'sent', queued: 'sending', retrying: 'retrying', failed: 'failed', skipped: 'not sent' };

/** " · email sent · WhatsApp not sent" — the honest state of outside deliveries. */
function deliveryNote(deliveries?: { channel: string; status: string }[]) {
  return (deliveries ?? []).filter((d) => d.channel !== 'in_app').map((d) => ` · ${d.channel === 'whatsapp' ? 'WhatsApp' : d.channel} ${DELIVERY_LABEL[d.status] ?? d.status}`).join('');
}
