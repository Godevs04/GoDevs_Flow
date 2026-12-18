import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { ArrowLeft, Bell, CheckCheck, ChefHat, Flame, Maximize2, Radio, Undo2, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { useCan, useTenant } from '../../../lib/session';
import { ErrorState, Skeleton, qty, toast, useNow } from '../../../ui';
import { FoodDot } from './OrderPage';
import { useRealtime } from './realtime';

interface KItem { _id: string; name: string; qtyMilli: number; note?: string; modifiers?: string[]; status: 'sent' | 'preparing' | 'ready'; foodType?: string }
interface Ticket { kotNo: string; orderId: string; orderNumber: string; table?: string; type: string; token?: number; station: string; sentAt: string; items: KItem[] }
interface KitchenData { tickets: Ticket[]; stations: string[]; serverTime: string }

type Col = 'new' | 'cooking' | 'ready';
const COLS: { id: Col; label: string; accent: string; glow: string }[] = [
  { id: 'new', label: 'New', accent: 'text-sky-300', glow: 'from-sky-400/25' },
  { id: 'cooking', label: 'Cooking', accent: 'text-amber-300', glow: 'from-amber-400/25' },
  { id: 'ready', label: 'Ready to serve', accent: 'text-emerald-300', glow: 'from-emerald-400/25' },
];

function columnOf(t: Ticket): Col {
  if (t.items.every((i) => i.status === 'ready')) return 'ready';
  if (t.items.some((i) => i.status !== 'sent')) return 'cooking';
  return 'new';
}

const STATION_KEY = 'gdf.kds.station';

export function KitchenPage() {
  const can = useCan();
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const [station, setStation] = useState(() => localStorage.getItem(STATION_KEY) ?? '');
  const [sound, setSound] = useState(false);
  const now = useNow(15_000);
  const seen = useRef<Set<string> | null>(null);
  const k = useQuery({
    queryKey: ['kitchen', branchId, station],
    queryFn: () => tenantApi.get<KitchenData>('/restaurant/kitchen', { branchId: branchId!, station: station || undefined }),
    enabled: Boolean(branchId),
    refetchInterval: 15_000,
  });
  const live = useRealtime(branchId, 'kitchen', () => qc.invalidateQueries({ queryKey: ['kitchen'] }));
  const skew = k.data ? new Date(k.data.serverTime).getTime() - Date.now() : 0;

  // chime for new KOTs
  useEffect(() => {
    if (!k.data) return;
    const ids = new Set(k.data.tickets.map((t) => t.kotNo));
    if (seen.current && sound && [...ids].some((x) => !seen.current!.has(x))) {
      try {
        const ctx = new AudioContext();
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = 880; g.gain.value = 0.08;
        o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.25);
      } catch { /* audio unavailable */ }
    }
    seen.current = ids;
  }, [k.data, sound]);

  const bump = useMutation({
    mutationFn: async ({ t, items, status }: { t: Ticket; items: KItem[]; status: 'preparing' | 'ready' | 'served' | 'sent' }) => {
      for (const i of items) await tenantApi.post(`/restaurant/kitchen/${t.orderId}/items/${i._id}`, { status });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['kitchen'] }),
    onError: toast.error,
  });
  const editable = can('restaurant.kitchen.edit');
  const tickets = k.data?.tickets ?? [];

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden bg-[#0c0f24] text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(50rem_30rem_at_10%_-10%,rgb(124_77_255/0.25),transparent_60%),radial-gradient(40rem_30rem_at_100%_110%,rgb(14_165_160/0.18),transparent_60%)]" aria-hidden />
      <header className="relative flex flex-wrap items-center gap-3 border-b border-white/10 px-4 py-3">
        <Link to="/app" aria-label="Leave kitchen display" className="flex size-9 items-center justify-center rounded-[10px] border border-white/10 bg-white/5 hover:bg-white/10"><ArrowLeft className="size-4" /></Link>
        <ChefHat className="size-5 text-violet-300" />
        <h1 className="text-[18px] font-semibold tracking-tight">Kitchen display</h1>
        <div className="ml-2 flex gap-1 overflow-x-auto rounded-[12px] bg-white/5 p-1">
          {['', ...(k.data?.stations ?? [])].map((s) => (
            <button key={s || 'all'} onClick={() => (setStation(s), localStorage.setItem(STATION_KEY, s))}
              className={cn('h-8 shrink-0 rounded-[9px] px-3 text-[13px] font-medium transition', station === s ? 'bg-white text-[#14163a]' : 'text-white/60 hover:text-white')}>{s || 'All stations'}</button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2 text-[12.5px]">
          {COLS.map((c) => <span key={c.id} className={cn('rounded-full bg-white/5 px-2.5 py-1 font-semibold tabular', c.accent)}>{c.label} {tickets.filter((t) => columnOf(t) === c.id).length}</span>)}
          <span className={cn('flex items-center gap-1 rounded-full px-2.5 py-1', live ? 'bg-emerald-400/15 text-emerald-300' : 'bg-white/5 text-white/50')}><Radio className="size-3" />{live ? 'Live' : 'Polling'}</span>
          <button onClick={() => setSound(!sound)} aria-label={sound ? 'Mute new-ticket chime' : 'Turn on new-ticket chime'} className="rounded-[9px] p-2 text-white/60 hover:bg-white/10 hover:text-white">{sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}</button>
          <button onClick={() => document.documentElement.requestFullscreen?.()} aria-label="Full screen" className="rounded-[9px] p-2 text-white/60 hover:bg-white/10 hover:text-white"><Maximize2 className="size-4" /></button>
        </div>
      </header>

      {!branchId ? <p className="p-10 text-center text-white/60">Choose a branch in the header first.</p>
        : k.isLoading ? <div className="grid flex-1 grid-cols-3 gap-4 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="rounded-panel opacity-20" />)}</div>
        : k.isError ? <div className="m-6 rounded-panel bg-white p-2 text-ink"><ErrorState error={k.error} onRetry={() => k.refetch()} /></div>
        : (
          <LayoutGroup>
            <div className="relative grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 md:grid-cols-3 md:overflow-hidden">
              {COLS.map((c) => {
                const list = tickets.filter((t) => columnOf(t) === c.id);
                return (
                  <section key={c.id} className="flex min-h-0 flex-col rounded-[18px] border border-white/10 bg-white/[0.03]">
                    <h2 className={cn('flex items-center justify-between rounded-t-[18px] bg-gradient-to-b to-transparent px-4 py-2.5 text-[13px] font-semibold tracking-[0.08em] uppercase', c.glow, c.accent)}>{c.label}<span className="tabular">{list.length}</span></h2>
                    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
                      {!list.length && <p className="py-10 text-center text-[13px] text-white/35">{c.id === 'new' ? 'No new tickets. New KOTs appear here instantly.' : c.id === 'cooking' ? 'Nothing on the stove.' : 'Nothing waiting at the pass.'}</p>}
                      <AnimatePresence>
                        {list.map((t) => {
                          const mins = Math.max(0, Math.floor((now + skew - new Date(t.sentAt).getTime()) / 60_000));
                          const late = c.id !== 'ready' && mins >= 20;
                          const warn = c.id !== 'ready' && mins >= 10;
                          return (
                            <motion.article key={t.kotNo} layout layoutId={t.kotNo} initial={{ opacity: 0, y: -10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                              className={cn('overflow-hidden rounded-[14px] border bg-gradient-to-b from-white/[0.10] to-white/[0.04] backdrop-blur', late ? 'pulse-alert border-rose-400/70' : warn ? 'border-amber-400/60' : 'border-white/10')}>
                              <header className="flex items-start justify-between gap-2 px-3 pt-2.5">
                                <div>
                                  <p className="text-[18px] leading-6 font-bold">{t.table ? `Table ${t.table}` : `${t.type === 'delivery' ? 'Delivery' : 'Takeaway'} #${t.token ?? '—'}`}</p>
                                  <p className="text-2xs text-white/50">{t.kotNo} · {t.station}</p>
                                </div>
                                <span className={cn('flex items-center gap-1 rounded-full px-2 py-0.5 text-[12.5px] font-bold tabular', late ? 'bg-rose-500 text-white' : warn ? 'bg-amber-400 text-[#2a1a00]' : 'bg-white/10 text-white/80')}>{late && <Flame className="size-3" />}{mins}m</span>
                              </header>
                              <ul className="mt-1.5 divide-y divide-white/5">
                                {t.items.map((i) => (
                                  <li key={i._id}>
                                    <button disabled={!editable || bump.isPending} onClick={() => bump.mutate({ t, items: [i], status: i.status === 'sent' ? 'preparing' : i.status === 'preparing' ? 'ready' : 'served' })}
                                      className="flex w-full items-start gap-2 px-3 py-2 text-left transition hover:bg-white/5 disabled:cursor-default">
                                      <span className={cn('mt-0.5 min-w-8 rounded-[7px] px-1.5 text-center text-[15px] font-bold tabular', i.status === 'ready' ? 'bg-emerald-400/20 text-emerald-200' : i.status === 'preparing' ? 'bg-amber-400/20 text-amber-200' : 'bg-white/10')}>{qty(i.qtyMilli)}</span>
                                      <span className="min-w-0 flex-1">
                                        <span className={cn('flex items-center gap-1.5 text-[15px] leading-5 font-semibold', i.status === 'ready' && 'text-emerald-200 line-through decoration-emerald-300/60')}><FoodDot type={i.foodType} />{i.name}</span>
                                        {!!i.modifiers?.length && <span className="block text-[12px] text-violet-200">+ {i.modifiers.join(', ')}</span>}
                                        {i.note && <span className="block text-[12.5px] font-medium text-amber-200">⚠ {i.note}</span>}
                                      </span>
                                      <span className="pt-1 text-2xs text-white/40 uppercase">{i.status === 'sent' ? 'start' : i.status === 'preparing' ? 'done' : 'served'}</span>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                              {editable && (
                                <footer className="flex gap-1.5 border-t border-white/10 p-2">
                                  {c.id === 'new' && <KButton onClick={() => bump.mutate({ t, items: t.items, status: 'preparing' })} icon={<Flame className="size-4" />}>Start all</KButton>}
                                  {c.id !== 'ready' && <KButton primary onClick={() => bump.mutate({ t, items: t.items.filter((i) => i.status !== 'ready'), status: 'ready' })} icon={<CheckCheck className="size-4" />}>All ready</KButton>}
                                  {c.id === 'ready' && <>
                                    <KButton onClick={() => bump.mutate({ t, items: t.items, status: 'sent' })} icon={<Undo2 className="size-4" />}>Recall</KButton>
                                    <KButton primary onClick={() => bump.mutate({ t, items: t.items, status: 'served' })} icon={<Bell className="size-4" />}>Picked up</KButton>
                                  </>}
                                </footer>
                              )}
                            </motion.article>
                          );
                        })}
                      </AnimatePresence>
                    </div>
                  </section>
                );
              })}
            </div>
          </LayoutGroup>
        )}
    </div>
  );
}

function KButton({ children, onClick, icon, primary }: { children: React.ReactNode; onClick: () => void; icon: React.ReactNode; primary?: boolean }) {
  return (
    <button onClick={onClick} className={cn('flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[10px] text-[13px] font-semibold transition active:scale-[0.98]', primary ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-[0_6px_16px_-6px_rgb(16_185_129/0.7)] hover:brightness-110' : 'bg-white/10 text-white/85 hover:bg-white/15')}>
      {icon}{children}
    </button>
  );
}
