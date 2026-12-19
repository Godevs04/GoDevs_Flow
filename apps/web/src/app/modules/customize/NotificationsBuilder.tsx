import { X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { SYSTEM_EVENTS, TRIGGERS, type NotificationsConfig, type Recipient } from '@godevsflow/shared/customization';
import { cn as clsx } from '../../../lib/cn';
import { useCan } from '../../../lib/session';
import { Badge, Select, toast } from '../../../ui';
import { useCatalog, useConfigList, useSaveConfig, type Catalog } from './api';
import { HistoryDrawer, SaveBar, fieldErrors } from './kit';

type Rule = NotificationsConfig['rules'][number];

export function NotificationsBuilder() {
  const catalog = useCatalog();
  const list = useConfigList<NotificationsConfig>('notifications');
  if (!catalog.data || list.isLoading) return null;
  const saved = list.data?.items.find((c) => c.key === 'default');
  return <Matrix key={saved?.version ?? 0} catalog={catalog.data} saved={saved} />;
}

function Matrix({ catalog, saved }: { catalog: Catalog; saved?: { version: number; data: NotificationsConfig; updatedAt?: string; updatedByName?: string } }) {
  const can = useCan();
  const editable = can('core.customization.configure');
  const initial = useMemo(() => saved?.data.rules ?? [], [saved]);
  const [rules, setRules] = useState<Rule[]>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [history, setHistory] = useState(false);
  const save = useSaveConfig<NotificationsConfig>('notifications');
  const dirty = JSON.stringify(rules) !== JSON.stringify(initial);
  const byEvent = new Map(rules.map((r, i) => [r.event, { r, i }]));
  const upsert = (event: Rule['event'], patch: Partial<Rule>) => {
    const cur = byEvent.get(event);
    if (cur) setRules(rules.map((r, i) => (i === cur.i ? { ...r, ...patch } : r)).filter((r) => r.recipients.length || r.channels.length));
    else setRules([...rules, { event, enabled: true, channels: ['in_app'], recipients: [], ...patch }]);
  };
  const onSave = (note: string) =>
    save.mutate({ key: 'default', data: { rules: rules.filter((r) => r.recipients.length) }, expectedVersion: saved?.version ?? 0, note }, {
      onSuccess: (r) => (toast.success(`Notification rules saved as v${r.version}`), setErrors({})),
      onError: (e) => (setErrors(fieldErrors(e)), toast.error(e)),
    });
  const name = (r: Recipient) => (r.kind === 'role' ? catalog.roles.find((x) => x._id === r.id)?.name : catalog.users.find((x) => x._id === r.id)?.name) ?? 'Unknown';
  const sections: [string, string[]][] = [
    ['Business events', catalog.triggers.filter((t) => t.active).map((t) => t.key)],
    ['Approvals, tasks and forms', Object.keys(SYSTEM_EVENTS)],
  ];
  return (
    <div className="flex min-h-[560px] flex-col">
      <div className="flex-1 overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="sticky top-0 z-[1] bg-solid/90 backdrop-blur">
            <tr className="text-left text-[11.5px] tracking-[0.04em] text-ink-3 uppercase">
              <th className="px-4 py-2 font-semibold">Event</th>
              {(Object.keys(catalog.channels) as (keyof Catalog['channels'])[]).map((c) => (
                <th key={c} className="w-24 px-2 py-2 text-center font-semibold">{catalog.channels[c]!.label}{!catalog.channels[c]!.available ? <span className="block text-2xs font-normal normal-case">not available yet</span> : catalog.channels[c]!.configured === false && <span className="block text-2xs font-normal text-warning normal-case">not set up</span>}</th>
              ))}
              <th className="px-3 py-2 font-semibold">Who is told</th>
            </tr>
          </thead>
          {sections.map(([title, events]) => (
            <tbody key={title}>
              <tr><th colSpan={5} className="border-t border-line bg-sunken/60 px-4 py-1.5 text-left text-[11.5px] font-semibold text-ink-2">{title}</th></tr>
              {events.map((ev) => {
                const cur = byEvent.get(ev as Rule['event']);
                const r = cur?.r;
                const idx = cur?.i;
                const err = idx !== undefined ? Object.entries(errors).find(([k]) => k.startsWith(`rules.${idx}`))?.[1] : undefined;
                return (
                  <tr key={ev} className="border-t border-line align-top">
                    <td className="px-4 py-2.5">
                      <span className="font-medium">{ev in TRIGGERS ? TRIGGERS[ev as keyof typeof TRIGGERS].label : SYSTEM_EVENTS[ev as keyof typeof SYSTEM_EVENTS]}</span>
                      <span className="block font-mono text-2xs text-ink-3">{ev}</span>
                      {err && <span className="block text-[12px] text-danger">{err}</span>}
                    </td>
                    {(Object.keys(catalog.channels) as Rule['channels'][number][]).map((c) => {
                      const avail = catalog.channels[c]!.available;
                      const on = Boolean(r?.channels.includes(c));
                      return (
                        <td key={c} className="px-2 py-2.5 text-center">
                          <input type="checkbox" className="size-4 accent-brand disabled:opacity-30" aria-label={`${c} for ${ev}`} disabled={!editable || !avail || !r?.recipients.length} checked={on}
                            title={avail ? (catalog.channels[c]!.configured === false ? 'No provider is configured on the server; deliveries will be logged as skipped' : undefined) : 'Not available'}
                            onChange={(e) => upsert(ev as Rule['event'], { channels: e.target.checked ? [...(r?.channels ?? []), c] : (r?.channels ?? []).filter((x) => x !== c) })} />
                        </td>
                      );
                    })}
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {r?.recipients.map((x, i) => (
                          <span key={i} className="inline-flex items-center gap-1 rounded-full bg-brand-soft/70 py-0.5 pr-1 pl-2.5 text-[12.5px] text-brand-strong">
                            {name(x)} <span className="text-2xs text-brand/60">{x.kind}</span>
                            {editable && <button type="button" aria-label={`Remove ${name(x)}`} onClick={() => upsert(ev as Rule['event'], { recipients: r.recipients.filter((_, j) => j !== i) })} className="rounded-full p-0.5 hover:bg-white"><X className="size-3" /></button>}
                          </span>
                        ))}
                        {!r?.recipients.length && <span className="text-[12px] text-ink-3">Nobody</span>}
                        {editable && (
                          <Select aria-label={`Add recipient for ${ev}`} value="" className={clsx('h-7 w-40 py-0 text-[12.5px]')} onChange={(e) => {
                            if (!e.target.value) return;
                            const [kind, id] = e.target.value.split(':') as ['role' | 'user', string];
                            if (r?.recipients.some((x) => x.id === id)) return;
                            upsert(ev as Rule['event'], { recipients: [...(r?.recipients ?? []), { kind, id }], channels: r?.channels.length ? r.channels : ['in_app'] });
                          }}>
                            <option value="">+ Add</option>
                            <optgroup label="Role">{catalog.roles.map((x) => <option key={x._id} value={`role:${x._id}`}>{x.name}</option>)}</optgroup>
                            <optgroup label="Person">{catalog.users.map((x) => <option key={x._id} value={`user:${x._id}`}>{x.name}</option>)}</optgroup>
                          </Select>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
        <p className="px-4 py-3 text-[12px] text-ink-3">
          In-app notifications appear under the bell instantly. Email (SMTP) and WhatsApp (an approved Meta template) are sent in the background and retried if the provider is briefly unavailable. A channel marked <span className="text-warning">not set up</span> has no provider configured on the server: its deliveries are recorded as <Badge>skipped</Badge> and nothing is sent. People need an email address or a mobile number on their user profile to receive these.
        </p>
      </div>
      <SaveBar version={saved?.version} updatedAt={saved?.updatedAt} updatedByName={saved?.updatedByName} dirty={dirty} saving={save.isPending} onSave={onSave} onDiscard={() => (setRules(initial), setErrors({}))} onHistory={() => setHistory(true)} />
      <HistoryDrawer<NotificationsConfig> kind="notifications" configKey="default" title="Notification rules" open={history} onClose={() => setHistory(false)}
        describe={(d) => !d.rules.length ? <p className="text-ink-3">No rules.</p> : (
          <ul className="space-y-1">{d.rules.map((r, i) => <li key={i}><span className="font-medium">{TRIGGERS[r.event as keyof typeof TRIGGERS]?.label ?? SYSTEM_EVENTS[r.event as keyof typeof SYSTEM_EVENTS]}</span> → {r.recipients.map(name).join(', ')} <span className="text-ink-3">({r.channels.join(', ')})</span></li>)}</ul>
        )} />
    </div>
  );
}
