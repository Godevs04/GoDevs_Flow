import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { evaluate } from '@godevsflow/shared/permissions';
import { config } from './config';
import { db } from './db/client';
import { liveSession, verifyAccessToken, type TenantClaims } from './lib/auth-tokens';
import { runWithTenant } from './lib/tenant-context';
import { UUID_RE } from './lib/z';
import { AppError } from './lib/errors';
import { loadTenantAuth, type TenantAuth } from './middleware/auth';

let io: Server | null = null;
let sweep: NodeJS.Timeout | null = null;

/** How often open connections are checked against ended sessions (sign-out, or another API process). */
const SESSION_SWEEP_MS = 3_000;
/** How often rights are reloaded for people whose rights changed in another API process. */
const RIGHTS_SWEEP_MS = 60_000;

type Live = { orgId: string; sid: string; onPhone: boolean; auth: TenantAuth; checkedAt: number };
const live = (s: { data: unknown }) => s.data as Live;
const phoneAllowed = (auth: TenantAuth) => auth.entitlements.switches.includes('mobile.access');
const roomAllowed = (auth: TenantAuth, branchId: string, channel: string) =>
  evaluate(auth, channel === 'kitchen' ? 'restaurant.kitchen.view' : 'restaurant.order.view', { branchId }).allowed;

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
      const session = await liveSession(claims.sid);
      if (!session) throw new Error('session ended');
      const onPhone = session.client === 'mobile';
      const orgId = String(claims.org);
      const auth = await runWithTenant({ organizationId: orgId }, () => loadTenantAuth(String(claims.sub), orgId));
      if (onPhone && !phoneAllowed(auth)) throw new Error('not in plan');
      Object.assign(socket.data, { orgId, sid: claims.sid, onPhone, auth, checkedAt: Date.now() } satisfies Live);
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
      if (!UUID_RE.test(branchId)) return;
      const channel = payload.channel === 'kitchen' ? 'kitchen' : 'floor';
      if (!roomAllowed(live(socket).auth, branchId, channel)) return;
      void socket.join(`org:${orgId}:${branchId}:${channel}`);
    });
  });
  sweep = setInterval(() => void checkConnections().catch(() => undefined), SESSION_SWEEP_MS);
  sweep.unref();
  return io;
}

/** Closes connections whose session has ended, and reloads rights that have not been checked for a while. */
async function checkConnections() {
  const sockets = [...(io?.sockets.sockets.values() ?? [])];
  if (!sockets.length) return;
  const ended = new Set((await db().session.findMany({ where: { id: { in: [...new Set(sockets.map((s) => live(s).sid))] }, revokedAt: { not: null } }, select: { id: true } })).map((s) => s.id));
  for (const s of sockets) if (ended.has(live(s).sid)) s.disconnect(true);
  const due = new Map(sockets.filter((s) => s.connected && Date.now() - live(s).checkedAt > RIGHTS_SWEEP_MS).map((s) => [live(s).auth.userId, live(s).orgId]));
  for (const [userId, orgId] of due) await refreshLiveAccess(orgId, userId);
}

/**
 * Applies a person's current rights to their open connections at once: a disabled person or suspended
 * business is disconnected; otherwise branch rooms they may no longer see are left. Without a user id,
 * everyone in the business is refreshed (a role was edited, for example).
 */
export async function refreshLiveAccess(orgId: string, userId?: string) {
  const sockets = [...(io?.sockets.sockets.values() ?? [])].filter((s) => live(s).orgId === orgId && (!userId || live(s).auth.userId === userId));
  for (const id of new Set(sockets.map((s) => live(s).auth.userId))) {
    const theirs = sockets.filter((s) => live(s).auth.userId === id);
    let auth: TenantAuth;
    try {
      auth = await runWithTenant({ organizationId: orgId }, () => loadTenantAuth(id, orgId));
    } catch (e) {
      // Only a definite refusal ends the connection; a database hiccup is retried by the next check.
      if (e instanceof AppError) for (const s of theirs) s.disconnect(true);
      continue;
    }
    for (const s of theirs) {
      if (live(s).onPhone && !phoneAllowed(auth)) { s.disconnect(true); continue; }
      Object.assign(s.data as Live, { auth, checkedAt: Date.now() });
      for (const room of s.rooms) {
        const [, , branchId, channel] = room.split(':');
        if (channel && branchId !== 'user' && !roomAllowed(auth, branchId!, channel)) void s.leave(room);
      }
    }
  }
}

export function emit(orgId: string, branchId: string, channels: ('kitchen' | 'floor')[], event: string, payload: unknown) {
  if (!io) return;
  for (const c of channels) io.to(`org:${orgId}:${branchId}:${c}`).emit(event, payload);
}

/** Pushes an event to one user's sockets (notifications). */
export function emitToUser(orgId: string, userId: string, event: string, payload: unknown) {
  io?.to(`org:${orgId}:user:${userId}`).emit(event, payload);
}

export function closeRealtime() {
  if (sweep) clearInterval(sweep);
  sweep = null;
  return new Promise<void>((resolve) => (io ? io.close(() => resolve()) : resolve()));
}
