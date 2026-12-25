import { create } from 'zustand';
import { API_ORIGIN } from './origin';

/**
 * Some hosts stop a server that nobody uses and start it again with the next request, which takes about a minute.
 *
 * After a quiet time the first question is therefore a harmless one, repeated until the server answers. Only then is
 * anything else sent. This matters most for renewing the sign-in: if the page gave up on that request and the server carried
 * it out later, the next renewal would look like a stolen token and end the session.
 *
 * Nothing here keeps a server awake: it asks only when a person needs something.
 */
export type ServerState = 'ok' | 'starting' | 'down';
export const useServer = create<{ state: ServerState }>(() => ({ state: 'ok' }));

/** Hosts wait 15 minutes before they stop a server. */
const QUIET_MS = 10 * 60_000;
const SAY_SO_MS = 4_000;
const TRY_MS = 20_000;
const PAUSE_MS = 3_000;
const GIVE_UP_MS = 100_000;

let lastAnswer = 0;
let asking: Promise<boolean> | null = null;

/** The API has just answered. */
export const answered = () => {
  lastAnswer = Date.now();
};
/** A request got no answer: the next one first waits until the server answers again. */
export const unanswered = () => {
  lastAnswer = 0;
};
const recently = () => Date.now() - lastAnswer < QUIET_MS;

/** True once the server answers; false when it does not within a minute and a half. Everybody who asks meanwhile shares one question. */
export function awake(): Promise<boolean> {
  if (recently()) return Promise.resolve(true);
  asking ??= ask().finally(() => {
    asking = null;
  });
  return asking;
}

async function ask() {
  const from = Date.now();
  const sayIt = setTimeout(() => useServer.setState({ state: 'starting' }), SAY_SO_MS);
  try {
    while (navigator.onLine && Date.now() - from < GIVE_UP_MS) {
      if (await answers()) {
        answered();
        useServer.setState({ state: 'ok' });
        return true;
      }
      await new Promise((r) => setTimeout(r, PAUSE_MS));
    }
    useServer.setState({ state: 'down' });
    return false;
  } finally {
    clearTimeout(sayIt);
  }
}

/** Reads the answer as well: while a server starts, its host may send a page of its own. */
async function answers() {
  try {
    const r = await fetch(`${API_ORIGIN}/api/healthz`, { cache: 'no-store', signal: AbortSignal.timeout(TRY_MS) });
    return r.ok && ((await r.json()) as { status?: string }).status === 'ok';
  } catch {
    return false;
  }
}

/** For content that can wait: runs `again` once a server that was asleep has started. Does nothing when it was awake, so a fault cannot repeat itself for ever. */
export function onceAwake(again: () => void) {
  if (!recently()) void awake().then((ok) => ok && again());
}
