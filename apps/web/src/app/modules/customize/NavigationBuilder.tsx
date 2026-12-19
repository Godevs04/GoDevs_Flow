import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { NavigationConfig } from '@godevsflow/shared/customization';
import { cn as clsx } from '../../../lib/cn';
import { useCan } from '../../../lib/session';
import { Badge, toast } from '../../../ui';
import { GROUP_ORDER, MODULE_GROUP, NavIcon } from '../../AppShell';
import { useCatalog, useConfigList, useSaveConfig, type Catalog } from './api';
import { HistoryDrawer, MoveButtons, SaveBar, fieldErrors, move, useReorder } from './kit';

type Item = Catalog['navigation'][number];

/** Sidebar groups are fixed (Sell, Stock, …); order applies within a group, as the sidebar renders it. */
function grouped(items: Item[], order: string[]) {
  const rank = new Map(order.map((p, i) => [p, i]));
  const sorted = items.map((it, i) => ({ it, i })).sort((a, b) => (rank.get(a.it.path) ?? 1000 + a.i) - (rank.get(b.it.path) ?? 1000 + b.i)).map((x) => x.it);
  const m = new Map<string, Item[]>();
  for (const it of sorted) {
    const g = MODULE_GROUP[it.moduleId] ?? it.moduleId;
    m.set(g, [...(m.get(g) ?? []), it]);
  }
  return [...m.entries()].sort((a, b) => GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0]));
}

export function NavigationBuilder() {
  const catalog = useCatalog();
  const list = useConfigList<NavigationConfig>('navigation');
  if (!catalog.data || list.isLoading) return null;
  const saved = list.data?.items.find((c) => c.key === 'default');
  return <NavEditor key={saved?.version ?? 0} catalog={catalog.data} saved={saved} />;
}

function NavEditor({ catalog, saved }: { catalog: Catalog; saved?: { version: number; data: NavigationConfig; updatedAt?: string; updatedByName?: string } }) {
  const can = useCan();
  const editable = can('core.customization.configure');
  const initial = useMemo<NavigationConfig>(() => saved?.data ?? { hidden: [], order: [] }, [saved]);
  const [cfg, setCfg] = useState<NavigationConfig>(initial);
  const [history, setHistory] = useState(false);
  const save = useSaveConfig<NavigationConfig>('navigation');
  const groups = grouped(catalog.navigation, cfg.order);
  const flat = groups.flatMap(([, items]) => items.map((i) => i.path));
  const dirty = JSON.stringify(cfg) !== JSON.stringify(initial);
  const hidden = new Set(cfg.hidden);
  const setGroup = (g: string, next: Item[]) => {
    const order = groups.flatMap(([name, items]) => (name === g ? next : items).map((i) => i.path));
    setCfg({ ...cfg, order });
  };
  const toggle = (p: string) => setCfg({ ...cfg, hidden: hidden.has(p) ? cfg.hidden.filter((x) => x !== p) : [...cfg.hidden, p] });
  const onSave = (note: string) =>
    save.mutate({ key: 'default', data: { hidden: cfg.hidden, order: flat }, expectedVersion: saved?.version ?? 0, note }, {
      onSuccess: (r) => toast.success(`Menu saved as v${r.version}. Everyone sees it on their next page load.`),
      onError: (e) => (toast.error(e), void fieldErrors(e)),
    });
  return (
    <div className="flex min-h-[560px] flex-col">
      <div className="grid flex-1 grid-cols-[1fr_300px]">
        <div className="space-y-4 overflow-y-auto p-4">
          {groups.map(([g, items]) => <Group key={g} name={g} items={items} hidden={hidden} editable={editable} onToggle={toggle} onReorder={(n) => setGroup(g, n)} />)}
        </div>
        <aside className="space-y-3 border-l border-line bg-sunken/40 p-4 text-[13px]">
          <p className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-4 text-positive" /> Hide and reorder only</p>
          <p className="text-ink-2">This changes what the sidebar shows. It never grants access: people still only see screens their role allows, in modules that are active. Hidden screens stay reachable by link for those who have permission — use roles to restrict access.</p>
          <p className="text-ink-2">Customisation, Modules and Roles cannot be hidden, so an admin can always undo a change.</p>
          <p className="text-ink-3">{cfg.hidden.length} hidden · {catalog.navigation.length} menu items in active modules</p>
        </aside>
      </div>
      <SaveBar version={saved?.version} updatedAt={saved?.updatedAt} updatedByName={saved?.updatedByName} dirty={dirty} saving={save.isPending} onSave={onSave} onDiscard={() => setCfg(initial)} onHistory={() => setHistory(true)} />
      <HistoryDrawer<NavigationConfig> kind="navigation" configKey="default" title="Navigation" open={history} onClose={() => setHistory(false)}
        describe={(d) => (
          <div className="space-y-2">
            <p><span className="text-ink-3">Hidden:</span> {d.hidden.length ? d.hidden.map((p) => catalog.navigation.find((n) => n.path === p)?.label ?? p).join(', ') : 'none'}</p>
            <p><span className="text-ink-3">Order:</span> {d.order.length ? d.order.map((p) => catalog.navigation.find((n) => n.path === p)?.label ?? p).join(' → ') : 'standard'}</p>
          </div>
        )} />
    </div>
  );
}

function Group({ name, items, hidden, editable, onToggle, onReorder }: { name: string; items: Item[]; hidden: Set<string>; editable: boolean; onToggle: (p: string) => void; onReorder: (n: Item[]) => void }) {
  const reorder = useReorder(items, onReorder);
  return (
    <section>
      <h3 className="mb-1.5 text-[11.5px] font-semibold tracking-[0.06em] text-ink-3 uppercase">{name}</h3>
      <ul data-reorder-list className="divide-y divide-line rounded-[12px] border border-line bg-solid/70" aria-label={`${name} menu items`}>
        {items.map((it, i) => {
          const off = hidden.has(it.path);
          return (
            <li key={it.path} {...(editable ? reorder.rowProps(i) : {})} className="flex items-center gap-2 px-2 py-1.5 data-[dragging]:opacity-40 data-[over]:bg-brand-soft/50">
              {editable ? reorder.grip(i, it.label) : <span className="w-6" />}
              <NavIcon name={it.icon} className={clsx('size-4', off ? 'text-ink-3/50' : 'text-ink-2')} />
              <span className={clsx('min-w-0 flex-1 text-[13px]', off && 'text-ink-3 line-through')}>{it.label}</span>
              <code className="hidden font-mono text-2xs text-ink-3 lg:block">{it.permission}</code>
              {editable && <MoveButtons index={i} count={items.length} label={it.label} onMove={(to) => onReorder(move(items, i, to))} />}
              {it.locked ? <Badge><Lock className="size-3" /> Always shown</Badge> : (
                <button type="button" disabled={!editable} onClick={() => onToggle(it.path)} aria-pressed={!off} aria-label={`${off ? 'Show' : 'Hide'} ${it.label}`}
                  className={clsx('inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium', off ? 'bg-sunken text-ink-3' : 'bg-positive-soft text-positive')}>
                  {off ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}{off ? 'Hidden' : 'Shown'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
