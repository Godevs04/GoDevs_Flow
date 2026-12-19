/**
 * One shared Redis connection for rate limits and health checks (BullMQ opens its own).
 * Only created when REDIS_URL is set; everything that uses Redis has an in-memory fallback.
 */
import { Redis } from 'ioredis';
import { config } from '../config';

let client: Redis | null = null;

export function redisConfigured(url: string | undefined = config.REDIS_URL): url is string {
  return Boolean(url);
}

/** The shared client, or null when Redis is not configured. Connects lazily on first command. */
export function redis(): Redis | null {
  if (!config.REDIS_URL) return null;
  client ??= new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2, enableOfflineQueue: true, lazyConnect: false, connectionName: 'gdf-api' });
  // Errors surface through commands (health shows "down"); an unhandled 'error' event would crash the process.
  if (client.listenerCount('error') === 0) client.on('error', () => undefined);
  return client;
}

/** 'up' | 'down' | 'not_configured', with a short timeout so health checks never hang. */
export async function redisStatus(timeoutMs = 1_000): Promise<'up' | 'down' | 'not_configured'> {
  const c = redis();
  if (!c) return 'not_configured';
  const ping = c.ping().then((r): 'up' | 'down' => (r === 'PONG' ? 'up' : 'down'), (): 'down' => 'down');
  const timeout = new Promise<'down'>((resolve) => setTimeout(() => resolve('down'), timeoutMs).unref());
  return Promise.race([ping, timeout]);
}

export async function closeRedis() {
  const c = client;
  client = null;
  if (c) await c.quit().catch(() => c.disconnect());
}
