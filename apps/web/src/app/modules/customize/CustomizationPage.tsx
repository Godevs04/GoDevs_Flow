import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { WIDGET_CATALOG, type DashboardConfig, type WidgetType } from '@godevsflow/shared/customization';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/session';
import { Denied, ErrorState, PageHeader, Skeleton, toast } from '../../../ui';
import { useCatalog, useConfigList, useSaveConfig, type Catalog } from './api';
import { LayoutEditor } from './dashboard';
import { FieldsBuilder } from './FieldsBuilder';
import { FormsBuilder } from './FormsBuilder';
import { HistoryDrawer, ListItem, ListPane, SaveBar, fieldErrors } from './kit';
import { NavigationBuilder } from './NavigationBuilder';
import { NotificationsBuilder } from './NotificationsBuilder';
import { WorkflowsBuilder } from './WorkflowsBuilder';

const TABS = [
  { key: 'fields', label: 'Fields', sub: 'Extra fields on records' },
  { key: 'forms', label: 'Forms', sub: 'Your own forms' },
  { key: 'workflows', label: 'Workflows', sub: 'Approvals and alerts' },
  { key: 'dashboard', label: 'Dashboard', sub: 'Home layout by role' },
  { key: 'navigation', label: 'Navigation', sub: 'Sidebar menu' },
  { key: 'notifications', label: 'Notifications', sub: 'Who hears about what' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export function CustomizationPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.key === params.get('tab'))?.key ?? 'fields') as Tab;
  const catalog = useCatalog();
  if (!can('core.customization.view')) return <Denied permission="core.customization.view" />;
  return (
    <div>
      <PageHeader title="Customisation" description="Shape GoDevsFlow to how your business works. Every change is validated, versioned and audited — roll back any time." />
      <div className="glass overflow-hidden rounded-panel">
        <nav role="tablist" aria-label="Customisation areas" className="flex overflow-x-auto border-b border-line bg-sunken/40">
          {TABS.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setParams({ tab: t.key }, { replace: true })}
              className={`relative min-w-[132px] border-r border-line px-4 py-2.5 text-left transition-colors ${tab === t.key ? 'bg-solid/90' : 'hover:bg-solid/50'}`}>
              {tab === t.key && <span className="brand-gradient absolute inset-x-0 top-0 h-0.5" aria-hidden />}
              <span className={`block text-[13px] font-semibold ${tab === t.key ? 'text-ink' : 'text-ink-2'}`}>{t.label}</span>
              <span className="block text-2xs text-ink-3">{t.sub}</span>
            </button>
          ))}
        </nav>
        {catalog.isLoading ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>
          : catalog.isError ? (catalog.error instanceof ApiError && catalog.error.status === 403 ? <Denied error={catalog.error} /> : <ErrorState error={catalog.error} onRetry={() => catalog.refetch()} />)
          : (
            <div role="tabpanel">
              {tab === 'fields' && <FieldsBuilder />}
              {tab === 'forms' && <FormsBuilder />}
              {tab === 'workflows' && <WorkflowsBuilder />}
              {tab === 'dashboard' && <DashboardDefaults catalog={catalog.data!} />}
              {tab === 'navigation' && <NavigationBuilder />}
              {tab === 'notifications' && <NotificationsBuilder />}
            </div>
          )}
      </div>
    </div>
  );
}

/** Role and organisation default home layouts. People can still personalise their own. */
function DashboardDefaults({ catalog }: { catalog: Catalog }) {
  const list = useConfigList<DashboardConfig>('dashboard');
  const [key, setKey] = useState('default');
  const saved = list.data?.items.find((c) => c.key === key);
  const targets = [{ key: 'default', label: 'Everyone (organisation default)' }, ...catalog.roles.map((r) => ({ key: `role-${r._id}`, label: r.name }))];
  return (
    <div className="grid min-h-[560px] grid-cols-[240px_1fr]">
      <ListPane title="Default for">
        {targets.map((t) => {
          const c = list.data?.items.find((x) => x.key === t.key);
          return <ListItem key={t.key} active={key === t.key} onClick={() => setKey(t.key)} title={t.label} meta={c ? `${c.data.widgets.length} widget(s) · v${c.version}` : t.key === 'default' ? 'Standard: Business pulse' : 'Uses organisation default'} />;
        })}
      </ListPane>
      {!list.isLoading && <DashboardTarget key={`${key}-${saved?.version ?? 0}`} configKey={key} label={targets.find((t) => t.key === key)?.label ?? key} saved={saved} />}
    </div>
  );
}

function DashboardTarget({ configKey, label, saved }: { configKey: string; label: string; saved?: { version: number; data: DashboardConfig; updatedAt?: string; updatedByName?: string } }) {
  const initial = useMemo<DashboardConfig>(() => saved?.data ?? { widgets: [{ id: 'pulse', type: 'business_pulse', filters: { branch: 'current', period: 'today' } }] }, [saved]);
  const [cfg, setCfg] = useState(initial);
  const [history, setHistory] = useState(false);
  const save = useSaveConfig<DashboardConfig>('dashboard');
  const can = useCan();
  const dirty = JSON.stringify(cfg) !== JSON.stringify(initial);
  const all = Object.keys(WIDGET_CATALOG) as WidgetType[];
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        <p className="text-[13px] text-ink-2">Layout shown on Home to <b>{label}</b> until a person saves their own. Widgets a person cannot see (missing permission or inactive module) are left out for them automatically.</p>
        <fieldset disabled={!can('core.customization.configure')}>
          <LayoutEditor widgets={cfg.widgets} onChange={(widgets) => setCfg({ widgets })} available={all} />
        </fieldset>
      </div>
      <SaveBar version={saved?.version} updatedAt={saved?.updatedAt} updatedByName={saved?.updatedByName} dirty={dirty} saving={save.isPending} onDiscard={() => setCfg(initial)} onHistory={() => setHistory(true)}
        onSave={(note) => save.mutate({ key: configKey, data: cfg, expectedVersion: saved?.version ?? 0, note }, { onSuccess: (r) => toast.success(`Default for ${label} saved as v${r.version}`), onError: (e) => (toast.error(e), void fieldErrors(e)) })} />
      <HistoryDrawer<DashboardConfig> kind="dashboard" configKey={configKey} title={`Dashboard — ${label}`} open={history} onClose={() => setHistory(false)}
        describe={(d) => <ol className="list-decimal space-y-0.5 pl-5">{d.widgets.map((w) => <li key={w.id}>{WIDGET_CATALOG[w.type].label}{w.filters?.period ? <span className="text-ink-3"> · {w.filters.period}</span> : null}</li>)}</ol>} />
    </div>
  );
}
