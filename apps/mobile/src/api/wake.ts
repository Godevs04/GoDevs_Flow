import * as Network from 'expo-network';
import { create } from 'zustand';
import { API_ORIGIN } from '@/lib/env';

/**
 * Some hosts stop a server that nobody uses and start it again with the next request, which takes about a minute.
 *
 * After a quiet time the first question is therefore a harmless one, repeated until the server answers. Only then is
 * anything else sent. This matters most for renewing the sign-in: if the app gave up on that request and the server carried it
 * out later, the next renewal would look like a stolen token and end the session. The website does the same (lib/wake.ts).
 */
export type ServerState = 'ok' | 'starting' | 'down';
export const useServer = create<{ state: ServerState }>(() => ({ state: 'ok' }));

/** Hosts wait 15 minutes before they stop a server. */
const QUIET_MS = 10 * 60_000;
const SAY_SO_MS = 4_000;
const TRY_MS = 20_000;
const PAUSE_MS = 3_000;
const GIVE_UP_MS = 100_000;
/** Without any connection to the host, waiting for its server is pointless. */
const NO_CONNECTION_TRIES = 3;

let lastAnswer = 0;
let asking: Promise<boolean> | null = null;

/** The API has just answered. */
export const answered = () => {
  lastAnswer = Date.now();
};
/** For tests: as if the app had just been opened. */
export const forgetAnswer = () => {
  lastAnswer = 0;
  useServer.setState({ state: 'ok' });
};

export async function isOffline() {
  const s = await Network.getNetworkStateAsync().catch(() => null);
  return s?.isConnected === false;
}

/** True once the server answers; false when it does not. Everybody who asks meanwhile shares one question. */
export function awake(): Promise<boolean> {
  if (Date.now() - lastAnswer < QUIET_MS) return Promise.resolve(true);
  asking ??= ask().finally(() => {
    asking = null;
  });
  return asking;
}

async function ask() {
  const from = Date.now();
  let unconnected = 0;
  const sayIt = setTimeout(() => useServer.setState({ state: 'starting' }), SAY_SO_MS);
  try {
    while (Date.now() - from < GIVE_UP_MS) {
      const r = await question();
      if (r === 'up') {
        answered();
        useServer.setState({ state: 'ok' });
        return true;
      }
      unconnected = r === 'no connection' ? unconnected + 1 : 0;
      if (unconnected >= NO_CONNECTION_TRIES || (await isOffline())) break;
      await new Promise((ok) => setTimeout(ok, PAUSE_MS));
    }
    useServer.setState({ state: 'down' });
    return false;
  } finally {
    clearTimeout(sayIt);
  }
}

/** Reads the answer as well: while a server starts, its host may send a page of its own. */
async function question(): Promise<'up' | 'not yet' | 'no connection'> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TRY_MS);
  try {
    const r = await fetch(`${API_ORIGIN}/api/healthz`, { credentials: 'omit', signal: ctl.signal });
    const body = (await r.json().catch(() => null)) as { status?: string } | null;
    return r.ok && body?.status === 'ok' ? 'up' : 'not yet';
  } catch {
    return ctl.signal.aborted ? 'not yet' : 'no connection';
  } finally {
    clearTimeout(timer);
  }
}
