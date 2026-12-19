import type { Server as HttpServer } from 'node:http';
import { Types } from 'mongoose';
import { Server } from 'socket.io';
import { evaluate } from '@godevsflow/shared/permissions';
import { config } from './config';
import { isSessionLive, verifyAccessToken, type TenantClaims } from './lib/auth-tokens';
import { runWithTenant } from './lib/tenant-context';
import { loadTenantAuth } from './middleware/auth';

let io: Server | null = null;

/**
 * Socket.IO for live kitchen/order updates. Sockets authenticate with the same access token as the
 * REST API; rooms are per organisation and branch, so events never cross tenants.
 */
export function attachRealtime(server: HttpServer) {
  io = new Server(server, { path: '/api/v1/realtime', cors: { origin: config.corsOrigins, credentials: true }, serveClient: false });
  io.use(async (socket, next) => {
    try {
      const token = String(socket.handshake.auth?.token ?? '');
      const claims = verifyAccessToken<TenantClaims>('tenant', token);
      if (!(await isSessionLive(claims.sid))) throw new Error('session ended');
      const orgId = new Types.ObjectId(claims.org);
      const auth = await runWithTenant({ organizationId: orgId }, () => loadTenantAuth(new Types.ObjectId(claims.sub), orgId));
      socket.data.orgId = String(orgId);
      socket.data.auth = auth;
      next();
    } catch {
      next(new Error('unauthorised'));
    }
  });
  io.on('connection', (socket) => {
    const orgId = socket.data.orgId as string;
    // Personal room for in-app notifications (customisation engine).
    void socket.join(`org:${orgId}:user:${String(socket.data.auth.userId)}`);
    socket.on('join', (payload: { branchId?: string; channel?: 'kitchen' | 'floor' }) => {
      const branchId = String(payload?.branchId ?? '');
      if (!Types.ObjectId.isValid(branchId)) return;
      const need = payload.channel === 'kitchen' ? 'restaurant.kitchen.view' : 'restaurant.order.view';
      if (!evaluate(socket.data.auth, need, { branchId }).allowed) return;
      void socket.join(`org:${orgId}:${branchId}:${payload.channel ?? 'floor'}`);
    });
  });
  return io;
}

export function emit(orgId: Types.ObjectId | string, branchId: Types.ObjectId | string, channels: ('kitchen' | 'floor')[], event: string, payload: unknown) {
  if (!io) return;
  for (const c of channels) io.to(`org:${orgId}:${branchId}:${c}`).emit(event, payload);
}

/** Pushes an event to one user's sockets (notifications). */
export function emitToUser(orgId: Types.ObjectId | string, userId: Types.ObjectId | string, event: string, payload: unknown) {
  io?.to(`org:${orgId}:user:${userId}`).emit(event, payload);
}

export function closeRealtime() {
  return new Promise<void>((resolve) => (io ? io.close(() => resolve()) : resolve()));
}
