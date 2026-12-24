import { Loader2, WifiOff } from 'lucide-react';
import { awake, useServer } from '../lib/wake';
import { Button } from '../ui/controls';

/** Says why nothing happens yet while a server that was idle starts, and offers another try when it does not. */
export function ServerNotice({ onBack }: { onBack?: () => void }) {
  const state = useServer((s) => s.state);
  if (state === 'ok') return null;
  const starting = state === 'starting';
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-3">
      <div role="status" className="pointer-events-auto flex max-w-lg items-center gap-3 rounded-panel border border-line bg-solid px-4 py-3 text-[13px] text-ink-2 shadow-[var(--shadow-lift)]">
        {starting ? <Loader2 className="size-4 shrink-0 animate-spin text-ink-3 motion-reduce:animate-none" aria-hidden /> : <WifiOff className="size-4 shrink-0 text-danger" aria-hidden />}
        <p>{starting ? 'The server is starting. After a quiet time this can take about a minute.' : 'The server does not answer. Check your connection and try again.'}</p>
        {!starting && <Button size="sm" onClick={() => { useServer.setState({ state: 'starting' }); void awake().then((ok) => ok && onBack?.()); }}>Try again</Button>}
      </div>
    </div>
  );
}
