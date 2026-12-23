import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_ORIGIN, ensureAccessToken } from '../../../lib/api';

/**
 * Subscribes to a branch channel (kitchen / floor) on the realtime socket and calls `onEvent`
 * for every server event. Falls back to polling (the caller's refetch interval) when offline.
 */
export function useRealtime(branchId: string | null | undefined, channel: 'kitchen' | 'floor', onEvent: (event: string, payload: unknown) => void) {
  const [connected, setConnected] = useState(false);
  const cb = useRef(onEvent);
  cb.current = onEvent;
  useEffect(() => {
    if (!branchId) return;
    let socket: Socket | null = null;
    let cancelled = false;
    void (async () => {
      const token = await ensureAccessToken('tenant');
      if (cancelled || !token) return;
      socket = io(API_ORIGIN || location.origin, { path: '/api/v1/realtime', auth: (send) => { void ensureAccessToken('tenant').then((token) => send({ token: token ?? '' })); }, transports: ['websocket', 'polling'] });
      socket.on('connect', () => {
        setConnected(true);
        socket!.emit('join', { branchId, channel });
      });
      socket.on('disconnect', () => setConnected(false));
      socket.on('connect_error', () => setConnected(false));
      socket.onAny((event, payload) => cb.current(event, payload));
    })();
    return () => {
      cancelled = true;
      socket?.disconnect();
      setConnected(false);
    };
  }, [branchId, channel]);
  return connected;
}
