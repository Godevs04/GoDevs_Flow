import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Blocks, ShoppingCart } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getModule } from '@godevsflow/shared/modules';
import { refresh, tenantApi } from '../../lib/api';
import { money } from '../../lib/format';
import { useCan } from '../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, PageHeader, Panel, TableSkeleton, toast, type Tone } from '../../ui';
import type { ModuleRow } from '../types';

/** Marketplace view of a module: price, what buying it today costs, and any order in progress. */
interface MarketItem {
  moduleId: string;
  priceMinor: number;
  quote: { moduleIds: string[]; amountMinor: number; totalMinor: number } | null;
  unavailableReason: string | null;
  openOrder: { id: string; number: string; status: 'awaiting_payment' | 'payment_submitted'; invoiceId?: string } | null;
}

const CATEGORY_LABEL: Record<string, string> = { foundation: 'Foundation', operations: 'Operations', finance: 'Finance', people: 'People', industry: 'Industry packs' };

function statusOf(m: ModuleRow): { label: string; tone: Tone } {
  switch (m.entitlement?.status) {
    case 'activated': return { label: 'Active', tone: 'positive' };
    case 'available': return { label: 'Included in plan', tone: 'info' };
    case 'deactivated': return { label: 'Deactivated', tone: 'neutral' };
    case 'suspended': return { label: 'Suspended by TeamGoDevs', tone: 'danger' };
    default: return { label: 'Available to buy', tone: 'neutral' };
  }
}

export function ModulesPage() {
  const can = useCan();
  const qc = useQueryClient();
  const modules = useQuery({ queryKey: ['modules'], queryFn: () => tenantApi.get<{ items: ModuleRow[] }>('/modules') });
  const [confirm, setConfirm] = useState<{ m: ModuleRow; action: 'activate' | 'deactivate' } | null>(null);
  const market = useQuery({ queryKey: ['marketplace'], queryFn: () => tenantApi.get<{ interval: 'monthly' | 'annual'; items: MarketItem[] }>('/marketplace') });
  const marketBy = new Map((market.data?.items ?? []).map((x) => [x.moduleId, x]));
  const [buy, setBuy] = useState<{ m: ModuleRow; item: MarketItem; key: string } | null>(null);
  // Arriving from a recommendation (?focus=<moduleId>): bring that module into view and, when it can be
  // bought by this user right now, open its order straight away. Runs once per visit.
  const [params] = useSearchParams();
  const focus = params.get('focus');
  const focused = useRef(false);
  useEffect(() => {
    if (!focus || focused.current || !modules.data || !market.data) return;
    focused.current = true;
    document.getElementById(`module-${focus}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const m = modules.data.items.find((x) => x.moduleId === focus);
    const item = market.data.items.find((x) => x.moduleId === focus);
    if (m && item && !m.entitlement && item.quote && !item.openOrder && can('core.subscription.manage')) setBuy({ m, item, key: crypto.randomUUID() });
  }, [focus, modules.data, market.data, can]);
  const order = useMutation({
    mutationFn: (b: { m: ModuleRow; key: string }) => tenantApi.post<{ order: { number: string; status: string }; invoice: { number: string; totalMinor: number } | null; activated: string[] }>('/marketplace/orders', { moduleId: b.m.moduleId }, { 'idempotency-key': b.key }),
    onSuccess: async (r, b) => {
      setBuy(null);
      await Promise.all([qc.invalidateQueries({ queryKey: ['marketplace'] }), qc.invalidateQueries({ queryKey: ['modules'] }), qc.invalidateQueries({ queryKey: ['billing'] })]);
      if (r.order.status === 'paid') {
        await refresh('tenant');
        toast.success(`${b.m.name} is active`);
      } else toast.success(`Order ${r.order.number} placed. Pay invoice ${r.invoice?.number} from Subscription & billing; ${b.m.name} switches on when the payment has arrived.`);
    },
    onError: (e) => toast.error(e),
  });

  const mutate = useMutation({
    mutationFn: ({ m, action }: { m: ModuleRow; action: 'activate' | 'deactivate' }) => tenantApi.post(`/modules/${m.moduleId}/${action}`),
    onSuccess: async (_d, { m, action }) => {
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: ['modules'] });
      await refresh('tenant'); // reload navigation and active modules
      toast.success(action === 'activate' ? `${m.name} is now active` : `${m.name} deactivated. Its data is kept.`);
    },
    onError: (e) => (setConfirm(null), toast.error(e)),
  });

  const groups = new Map<string, ModuleRow[]>();
  for (const m of modules.data?.items ?? []) groups.set(m.category, [...(groups.get(m.category) ?? []), m]);
  const names = new Map((modules.data?.items ?? []).map((m) => [m.moduleId, m.name]));

  return (
    <div>
      <PageHeader title="Modules" description="Switch on what your business uses. Deactivating a module hides it but never deletes its records." />
      {modules.isLoading ? (
        <Panel flush><TableSkeleton rows={4} cols={3} /></Panel>
      ) : modules.isError ? (
        <Panel><ErrorState error={modules.error} onRetry={() => modules.refetch()} /></Panel>
      ) : modules.data!.items.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Blocks className="size-5" />}
            title="No modules are released for activation yet"
            body="The core platform (organisation, branches, users, roles and audit) is active. Business modules such as billing, inventory and accounts appear here as TeamGoDevs releases them."
          />
        </Panel>
      ) : (
        <div className="flex flex-col gap-4">
          {[...groups.entries()].map(([cat, items]) => (
            <Panel key={cat} flush title={CATEGORY_LABEL[cat] ?? cat}>
              <ul className="divide-y divide-line">
                {items.map((m) => {
                  const s = statusOf(m);
                  const ent = m.entitlement?.status;
                  const canActivate = (ent === 'available' || ent === 'deactivated') && m.missingDependencies.length === 0;
                  return (
                    <li key={m.moduleId} id={`module-${m.moduleId}`} className={`flex scroll-mt-24 flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 transition-colors ${focus === m.moduleId ? 'bg-brand-soft/60' : ''}`}>
                      <div className="min-w-[240px] flex-1">
                        <p className="flex items-center gap-2 font-medium">{m.name}<span className="font-mono text-2xs font-normal text-ink-3">v{m.version}</span></p>
                        <p className="text-[13px] text-ink-3">{m.description}</p>
                        {m.dependencies.length > 0 && (
                          <p className="mt-1 text-[12px] text-ink-3">
                            Needs {m.dependencies.map((d) => names.get(d) ?? getModule(d)?.name ?? d).join(', ')}
                            {m.missingDependencies.length > 0 && ent !== 'activated' && (
                              <span className="text-warning"> — activate {m.missingDependencies.map((d) => names.get(d) ?? d).join(', ')} first</span>
                            )}
                          </p>
                        )}
                      </div>
                      <Badge tone={s.tone}>{s.label}</Badge>
                      {can('core.module.configure') && (
                        <div className="w-28 text-right">
                          {ent === 'activated' ? (
                            <Button size="sm" variant="ghost" onClick={() => setConfirm({ m, action: 'deactivate' })}>Deactivate</Button>
                          ) : (
                            <Button size="sm" variant="primary" disabled={!canActivate} onClick={() => setConfirm({ m, action: 'activate' })}>Activate</Button>
                          )}
                        </div>
                      )}
                      {!m.entitlement && <MarketCell m={m} item={marketBy.get(m.moduleId)} interval={market.data?.interval} canBuy={can('core.subscription.manage')} onBuy={(item) => setBuy({ m, item, key: crypto.randomUUID() })} />}
                    </li>
                  );
                })}
              </ul>
            </Panel>
          ))}
        </div>
      )}
      <Dialog
        open={buy !== null}
        onClose={() => setBuy(null)}
        title={`Buy ${buy?.m.name}?`}
        footer={<><Button onClick={() => setBuy(null)}>Cancel</Button><Button variant="primary" icon={<ShoppingCart className="size-4" />} loading={order.isPending} onClick={() => buy && order.mutate(buy)}>{buy?.item.quote?.totalMinor ? `Place order · ${money(buy.item.quote.totalMinor)}` : 'Add module'}</Button></>}
      >
        {buy?.item.quote && (
          <div className="flex flex-col gap-2 text-[13px]">
            {buy.item.quote.moduleIds.length > 1 && <p>It needs {buy.item.quote.moduleIds.filter((x) => x !== buy.m.moduleId).map((x) => names.get(x) ?? getModule(x)?.name ?? x).join(', ')}, which {buy.item.quote.moduleIds.length > 2 ? 'are' : 'is'} added to the same order.</p>}
            <p>This period (prorated): {buy.item.quote.totalMinor !== buy.item.quote.amountMinor && <><span className="font-medium tabular">{money(buy.item.quote.amountMinor)}</span>, with GST </>}<span className="font-semibold tabular">{money(buy.item.quote.totalMinor)}</span>. After that it renews with your subscription.</p>
            <p className="text-ink-3">You get an invoice to pay online. The module switches on as soon as the payment has arrived.</p>
          </div>
        )}
      </Dialog>
      <Dialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm?.action === 'activate' ? `Activate ${confirm.m.name}?` : `Deactivate ${confirm?.m.name}?`}
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant={confirm?.action === 'activate' ? 'primary' : 'danger'} loading={mutate.isPending} onClick={() => confirm && mutate.mutate(confirm)}>
              {confirm?.action === 'activate' ? 'Activate' : 'Deactivate'}
            </Button>
          </>
        }
      >
        {confirm?.action === 'activate'
          ? 'Its screens appear in the menu for users whose roles include its permissions.'
          : 'Its screens disappear for everyone. All records are kept and come back if you reactivate.'}
      </Dialog>
    </div>
  );
}

function MarketCell({ m, item, interval, canBuy, onBuy }: { m: ModuleRow; item?: MarketItem; interval?: 'monthly' | 'annual'; canBuy: boolean; onBuy: (item: MarketItem) => void }) {
  if (!item) return m.priceMonthlyMinor > 0 ? <span className="text-[12px] text-ink-3 tabular">{money(m.priceMonthlyMinor)}/mo add-on</span> : null;
  if (item.openOrder) {
    return (
      <Link to="/app/subscription" className="text-[12px] text-info hover:underline">
        Order {item.openOrder.number} · {item.openOrder.status === 'payment_submitted' ? 'payment on its way' : 'awaiting payment'}
      </Link>
    );
  }
  return (
    <div className="flex items-center gap-2">
      {item.priceMinor > 0 && <span className="text-[12px] text-ink-3 tabular">{money(item.priceMinor)}/{interval === 'annual' ? 'yr' : 'mo'} add-on</span>}
      {canBuy && item.quote && <Button size="sm" icon={<ShoppingCart className="size-3.5" />} onClick={() => onBuy(item)}>Buy</Button>}
      {item.unavailableReason && <span className="text-[12px] text-warning">{item.unavailableReason}</span>}
    </div>
  );
}
