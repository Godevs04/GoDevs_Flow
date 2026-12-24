import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { io } from 'socket.io-client';
import { API_ORIGIN } from '@/lib/env';
import { appClosed, useSession } from '@/session/store';
import { realtimeToken } from './client';

/** Refreshes notifications and approvals the moment the server announces one, while the app is open. */
export function useRealtime() {
  const qc = useQueryClient();
  const who = useSession((s) => (s.status === 'signed-in' && s.session && !appClosed(s.session) ? `${s.session.organization.id}:${s.session.user.id}` : null));
  useEffect(() => {
    if (!who) return;
    // The token travels in the connection handshake, never in the address.
    const socket = io(API_ORIGIN, { path: '/api/v1/realtime', transports: ['websocket'], auth: (cb) => void realtimeToken().then((token) => cb({ token })) });
    const refresh = () => {
      for (const path of ['/notifications', '/approvals', '/support']) void qc.invalidateQueries({ predicate: (q) => q.queryKey[3] === path });
    };
    socket.on('notification', refresh);
    // Anything announced while disconnected was missed.
    socket.io.on('reconnect', refresh);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') { socket.connect(); refresh(); } else if (st === 'background') socket.disconnect();
    });
    return () => { sub.remove(); socket.disconnect(); };
  }, [who, qc]);
}
