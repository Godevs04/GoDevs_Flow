import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Webhook } from 'lucide-react';
import { useState } from 'react';
import { API_ENDPOINTS, API_LOG_DAYS, API_SCOPE_IDS, API_SCOPES, PUBLIC_API_PATH, WEBHOOK_EVENTS, webhookEventLabel, type ApiScope, type WebhookEvent } from '@godevsflow/shared/entitlements';
import { API_ORIGIN, ApiError, tenantApi } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { useIsOwner, useTenant } from '../../lib/session';
import { Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Pager, Panel, Select, Table, TableSkeleton, Tabs, Td, Th, toast, Tr, UpgradeNotice } from '../../ui';
import { count } from './plan-usage';

interface Key { id: string; name: string; prefix: string; scopes: ApiScope[]; branchIds: string[]; createdByName: string; createdAt: string; expiresAt: string | null; lastUsedAt: string | null; status: 'active' | 'expired' | 'revoked' }
interface Hook { id: string; url: string; events: WebhookEvent[]; status: 'active' | 'paused' | 'failing'; createdAt: string }
interface Delivery { id: string; event: WebhookEvent; status: 'waiting' | 'delivered' | 'failed'; attempts: number; nextAttemptAt: string | null; responseStatus: number | null; error: string | null; createdAt: string; payload: unknown }
interface Log { items: { id: string; at: string; key: string | null; method: string; route: string; status: number; durationMs: number }[]; total: number; limit: number; days: { day: string; requests: number; errors: number; medianMs: number }[] }
type Tab = 'keys' | 'webhooks' | 'log' | 'guide';
const toggle = <T,>(all: T[], x: T) => (all.includes(x) ? all.filter((y) => y !== x) : [...all, x]);
const fieldErrors = (e: unknown) => (e instanceof ApiError && e.details?.fields) || null;

/** Connections to other systems. Only the owner opens it: a key carries data out of the business. */
export function IntegrationsPage() {
  const owner = useIsOwner();
  const on = useTenant((s) => s.session?.entitlements?.switches ?? []);
  const [tab, setTab] = useState<Tab>('keys');
  const [secret, setSecret] = useState<{ title: string; value: string } | null>(null);
  if (!owner) return <EmptyState title="Only the owner can open this" body="API keys and webhooks can carry data out of the business." />;
  const api = on.includes('api.public_access');
  const hooks = on.includes('api.webhooks');
  return (
    <div>
      <PageHeader title="API and webhooks" description="Let your website and other systems read from GoDevsFlow, or be told when something happens." />
      <Tabs value={tab} onChange={setTab} className="mb-4" items={[{ value: 'keys', label: 'API keys' }, { value: 'webhooks', label: 'Webhooks' }, { value: 'log', label: 'Requests' }, { value: 'guide', label: 'How to use it' }]} />
      {tab === 'keys' && <Keys canAdd={api} onSecret={setSecret} />}
      {tab === 'webhooks' && <Hooks canAdd={hooks} onSecret={setSecret} />}
      {tab === 'log' && <Requests />}
      {tab === 'guide' && <Guide />}
      <Dialog open={secret !== null} onClose={() => setSecret(null)} title={secret?.title ?? ''} wide footer={<Button variant="primary" onClick={() => setSecret(null)}>I have stored it safely</Button>}>
        <p className="mb-3 text-[13px]">Copy it now. For your safety it is not shown again. Anyone who has it can use it, so do not send it by email or chat.</p>
        <div className="flex items-center gap-2"><code className="min-w-0 flex-1 rounded-control border border-line bg-sunken px-3 py-2 font-mono text-[12.5px] break-all">{secret?.value}</code>
          <Button icon={<Copy className="size-3.5" />} onClick={() => void navigator.clipboard.writeText(secret!.value).then(() => toast.success('Copied'), () => toast.error('Could not copy. Select the text instead.'))}>Copy</Button></div>
      </Dialog>
    </div>
  );
}

type Secret = (s: { title: string; value: string }) => void;

function Keys({ canAdd, onSecret }: { canAdd: boolean; onSecret: Secret }) {
  const qc = useQueryClient();
  const branches = useTenant((s) => s.session?.branches ?? []);
  const q = useQuery({ queryKey: ['integrations', 'keys'], queryFn: () => tenantApi.get<{ items: Key[] }>('/api-keys') });
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<{ key: Key; what: 'revoke' | 'rotate' } | null>(null);
  const done = () => qc.invalidateQueries({ queryKey: ['integrations', 'keys'] });
  const act = useMutation({
    mutationFn: async ({ key, what }: { key: Key; what: 'revoke' | 'rotate' }) => tenantApi.post<{ key?: string }>(`/api-keys/${key.id}/${what}`),
    onSuccess: async (r, { key }) => { setAsking(null); await done(); if (r.key) onSecret({ title: `New key for ${key.name}`, value: r.key }); else toast.success('Key revoked. It stopped working at once.'); },
    onError: toast.error,
  });
  const items = q.data?.items ?? [];
  if (!canAdd && q.isSuccess && !items.length) return <Panel><UpgradeNotice feature="api.public_access" /></Panel>;
  return (
    <Panel flush title="API keys" actions={canAdd && <Button size="sm" variant="primary" onClick={() => setAdding(true)}>New key</Button>}>
      {!canAdd && items.length > 0 && <p className="border-b border-line bg-warning-soft px-4 py-2.5 text-[13px] text-warning">Your plan does not include the API any more, so these keys do not work.</p>}
      {q.isLoading ? <TableSkeleton cols={5} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !items.length ? <EmptyState icon={<KeyRound className="size-5" />} title="No keys yet" body="Make one key for each system, so that you can end one without the others." /> : (
        <Table>
          <thead><tr><Th>Key</Th><Th>May</Th><Th>Branches</Th><Th>Last used</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>{items.map((k) => (
            <Tr key={k.id}>
              <Td><span className="font-medium">{k.name}</span><span className="block font-mono text-2xs text-ink-3">{k.prefix}…</span></Td>
              <Td className="text-[12px] text-ink-2">{k.scopes.map((s) => API_SCOPES[s]?.label ?? s).join(', ')}</Td>
              <Td className="text-[12px] text-ink-2">{k.branchIds.length ? k.branchIds.map((b) => branches.find((x) => x.id === b)?.name ?? 'Closed branch').join(', ') : 'All'}</Td>
              <Td className="text-ink-2">{k.lastUsedAt ? dateTime(k.lastUsedAt) : 'Never'}</Td>
              <Td><Badge tone={k.status === 'active' ? 'positive' : 'neutral'}>{k.status === 'active' ? 'Works' : k.status === 'expired' ? 'Expired' : 'Revoked'}</Badge>{k.status === 'active' && k.expiresAt && <span className="block text-2xs text-ink-3">until {dateTime(k.expiresAt)}</span>}</Td>
              <Td align="right">{k.status === 'active' && <span className="flex justify-end gap-1">{canAdd && <Button size="sm" onClick={() => setAsking({ key: k, what: 'rotate' })}>Replace</Button>}<Button size="sm" variant="ghost" onClick={() => setAsking({ key: k, what: 'revoke' })}>Revoke</Button></span>}</Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
      {adding && <NewKey onClose={() => setAdding(false)} onDone={async (name, value) => { setAdding(false); await done(); onSecret({ title: `Key for ${name}`, value }); }} />}
      <Dialog open={asking !== null} onClose={() => setAsking(null)} tone={asking?.what === 'revoke' ? 'danger' : undefined} title={asking?.what === 'revoke' ? `Revoke ${asking.key.name}?` : `Replace ${asking?.key.name}?`}
        footer={<><Button onClick={() => setAsking(null)}>Cancel</Button><Button variant={asking?.what === 'revoke' ? 'danger' : 'primary'} loading={act.isPending} onClick={() => act.mutate(asking!)}>{asking?.what === 'revoke' ? 'Revoke key' : 'Make the new key'}</Button></>}>
        <p className="text-[13px]">{asking?.what === 'revoke' ? 'The system that uses it is refused from this moment. This cannot be undone.' : 'You get a new key with the same rights. The old one goes on working for 24 hours, so that you can change it over.'}</p>
      </Dialog>
    </Panel>
  );
}

function NewKey({ onClose, onDone }: { onClose: () => void; onDone: (name: string, key: string) => Promise<void> }) {
  const branches = useTenant((s) => s.session?.branches ?? []);
  const [d, setD] = useState({ name: '', scopes: [] as ApiScope[], branchIds: [] as string[], days: '' });
  const save = useMutation({
    mutationFn: () => tenantApi.post<{ key: string }>('/api-keys', { name: d.name, scopes: d.scopes, branchIds: d.branchIds, expiresAt: d.days ? new Date(Date.now() + Number(d.days) * 86_400_000).toISOString() : null }),
    onSuccess: (r) => onDone(d.name, r.key),
    onError: (e) => { if (!fieldErrors(e)) toast.error(e); },
  });
  const errors = fieldErrors(save.error) ?? {};
  return (
    <Dialog open onClose={onClose} title="New API key" wide footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Make the key</Button></>}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="What is it for?" error={errors.name}>{(p) => <Input {...p} value={d.name} placeholder="Our website" onChange={(e) => setD({ ...d, name: e.target.value })} data-autofocus />}</Field>
          <Field label="Ends">{(p) => <Select {...p} value={d.days} onChange={(e) => setD({ ...d, days: e.target.value })}><option value="">When I revoke it</option><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In a year</option></Select>}</Field>
        </div>
        <fieldset><legend className="text-[13px] font-medium text-ink-2">What it may do</legend>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">{API_SCOPE_IDS.map((s) => <Checkbox key={s} checked={d.scopes.includes(s)} onChange={() => setD({ ...d, scopes: toggle(d.scopes, s) })} label={API_SCOPES[s].label} />)}</div>
          {errors.scopes && <p role="alert" className="mt-1 text-[12px] text-danger">{errors.scopes}</p>}
        </fieldset>
        {branches.length > 1 && (
          <fieldset><legend className="text-[13px] font-medium text-ink-2">Only these branches</legend><p className="text-[12px] text-ink-3">Leave all empty for every branch.</p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">{branches.map((b) => <Checkbox key={b.id} checked={d.branchIds.includes(b.id)} onChange={() => setD({ ...d, branchIds: toggle(d.branchIds, b.id) })} label={b.name} />)}</div>
          </fieldset>
        )}
      </div>
    </Dialog>
  );
}

const HOOK_STATUS = { active: ['positive', 'On'], paused: ['neutral', 'Paused'], failing: ['danger', 'Switched off after failures'] } as const;

function Hooks({ canAdd, onSecret }: { canAdd: boolean; onSecret: Secret }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['integrations', 'webhooks'], queryFn: () => tenantApi.get<{ items: Hook[] }>('/webhooks') });
  const [editing, setEditing] = useState<Hook | 'new' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Hook | null>(null);
  const done = () => qc.invalidateQueries({ queryKey: ['integrations', 'webhooks'] });
  const status = useMutation({ mutationFn: (h: Hook) => tenantApi.patch(`/webhooks/${h.id}`, { status: h.status === 'active' ? 'paused' : 'active' }), onSuccess: done, onError: toast.error });
  const remove = useMutation({ mutationFn: (h: Hook) => tenantApi.del(`/webhooks/${h.id}`), onSuccess: async () => (setRemoving(null), await done(), toast.success('Address removed')), onError: toast.error });
  const items = q.data?.items ?? [];
  if (!canAdd && q.isSuccess && !items.length) return <Panel><UpgradeNotice feature="api.webhooks" /></Panel>;
  return (
    <div className="flex flex-col gap-4">
      <Panel flush title="Addresses" actions={canAdd && <Button size="sm" variant="primary" onClick={() => setEditing('new')}>New address</Button>}>
        {q.isLoading ? <TableSkeleton cols={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !items.length ? <EmptyState icon={<Webhook className="size-5" />} title="No addresses yet" body="Add the address of your system. It gets a signed message each time a chosen event happens." /> : (
          <Table>
            <thead><tr><Th>Address</Th><Th>Events</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>{items.map((h) => (
              <Tr key={h.id} selected={open === h.id}>
                <Td className="max-w-[320px] font-mono text-[12px] break-all">{h.url}</Td>
                <Td className="text-[12px] text-ink-2">{h.events.map(webhookEventLabel).join(', ')}</Td>
                <Td><Badge tone={HOOK_STATUS[h.status][0]}>{HOOK_STATUS[h.status][1]}</Badge></Td>
                <Td align="right"><span className="flex flex-wrap justify-end gap-1">
                  <Button size="sm" onClick={() => setOpen(open === h.id ? null : h.id)}>Messages</Button>
                  {canAdd && <><Button size="sm" onClick={() => setEditing(h)}>Edit</Button><Button size="sm" onClick={() => status.mutate(h)}>{h.status === 'active' ? 'Pause' : 'Switch on'}</Button></>}
                  <Button size="sm" variant="ghost" onClick={() => setRemoving(h)}>Remove</Button>
                </span></Td>
              </Tr>
            ))}</tbody>
          </Table>
        )}
      </Panel>
      {open && <Deliveries id={open} canSend={canAdd} />}
      {editing && <HookDialog hook={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={async (secret) => { setEditing(null); await done(); if (secret) onSecret({ title: 'Secret for checking the signature', value: secret }); }} />}
      <Dialog open={removing !== null} onClose={() => setRemoving(null)} tone="danger" title="Remove this address?" footer={<><Button onClick={() => setRemoving(null)}>Cancel</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(removing!)}>Remove</Button></>}>
        <p className="text-[13px]">It gets no more messages, and the list of messages sent to it is deleted. Pause it instead if you want to keep them.</p>
      </Dialog>
    </div>
  );
}

function HookDialog({ hook, onClose, onDone }: { hook: Hook | null; onClose: () => void; onDone: (secret?: string) => Promise<void> }) {
  const [url, setUrl] = useState(hook?.url ?? '');
  const [events, setEvents] = useState<WebhookEvent[]>(hook?.events ?? []);
  const onError = (e: unknown) => { if (!fieldErrors(e)) toast.error(e); };
  const save = useMutation({ mutationFn: () => (hook ? tenantApi.patch<{ secret?: string }>(`/webhooks/${hook.id}`, { url, events }) : tenantApi.post<{ secret?: string }>('/webhooks', { url, events })), onSuccess: (r) => onDone(r.secret), onError });
  const renew = useMutation({ mutationFn: () => tenantApi.post<{ secret: string }>(`/webhooks/${hook!.id}/new-secret`), onSuccess: (r) => onDone(r.secret), onError: toast.error });
  const errors = fieldErrors(save.error) ?? {};
  return (
    <Dialog open onClose={onClose} title={hook ? 'Edit address' : 'New address'} wide
      footer={<>{hook && <Button variant="ghost" className="mr-auto" loading={renew.isPending} onClick={() => renew.mutate()}>Make a new secret</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="flex flex-col gap-4">
        <Field label="Address" error={errors.url} hint="A public https address of your system">{(p) => <Input {...p} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/godevsflow" className="font-mono" data-autofocus />}</Field>
        <fieldset><legend className="text-[13px] font-medium text-ink-2">Tell it about</legend>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">{WEBHOOK_EVENTS.map((e) => <Checkbox key={e} checked={events.includes(e)} onChange={() => setEvents(toggle(events, e))} label={webhookEventLabel(e)} />)}</div>
          {errors.events && <p role="alert" className="mt-1 text-[12px] text-danger">{errors.events}</p>}
        </fieldset>
      </div>
    </Dialog>
  );
}

const SENT = { waiting: ['info', 'Waiting'], delivered: ['positive', 'Delivered'], failed: ['danger', 'Given up'] } as const;

function Deliveries({ id, canSend }: { id: string; canSend: boolean }) {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const key = ['integrations', 'deliveries', id, page];
  const q = useQuery({ queryKey: key, queryFn: () => tenantApi.get<{ items: Delivery[]; total: number; limit: number }>(`/webhooks/${id}/deliveries`, { page }), refetchInterval: 15_000 });
  const again = useMutation({ mutationFn: (d: Delivery) => tenantApi.post(`/webhooks/deliveries/${d.id}/resend`), onSuccess: async () => (await qc.invalidateQueries({ queryKey: key }), toast.success('Sending it again')), onError: toast.error });
  return (
    <Panel flush title="Messages of the last 30 days">
      {q.isLoading ? <TableSkeleton cols={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data!.items.length ? <EmptyState title="Nothing sent yet" body="A message appears here when one of the chosen events happens." /> : (
        <>
          <Table>
            <thead><tr><Th>When</Th><Th>Event</Th><Th>Result</Th><Th align="right">Tries</Th><Th /></tr></thead>
            <tbody>{q.data!.items.map((d) => (
              <Tr key={d.id}>
                <Td className="text-ink-2">{dateTime(d.createdAt)}</Td>
                <Td>{webhookEventLabel(d.event)}<details className="text-[12px] text-ink-3"><summary className="cursor-pointer">Contents</summary><pre className="mt-1 max-w-[420px] overflow-x-auto rounded-control bg-sunken p-2 font-mono text-2xs">{JSON.stringify(d.payload, null, 2)}</pre></details></Td>
                <Td><Badge tone={SENT[d.status][0]}>{SENT[d.status][1]}</Badge>{d.error && <span className="block text-[12px] text-ink-3">{d.error}</span>}{d.status === 'waiting' && d.attempts > 0 && d.nextAttemptAt && <span className="block text-[12px] text-ink-3">Next try {dateTime(d.nextAttemptAt)}</span>}</Td>
                <Td align="right">{d.attempts}</Td>
                <Td align="right">{canSend && d.status !== 'waiting' && <Button size="sm" loading={again.isPending && again.variables?.id === d.id} onClick={() => again.mutate(d)}>Send again</Button>}</Td>
              </Tr>
            ))}</tbody>
          </Table>
          <Pager page={page} total={q.data!.total} limit={q.data!.limit} onPage={setPage} />
        </>
      )}
    </Panel>
  );
}

function Requests() {
  const [page, setPage] = useState(1);
  const [errors, setErrors] = useState(false);
  const q = useQuery({ queryKey: ['integrations', 'requests', page, errors], queryFn: () => tenantApi.get<Log>('/api-requests', { page, errors: errors ? 'true' : undefined }) });
  const days = q.data?.days ?? [];
  const sum = (k: 'requests' | 'errors') => days.reduce((n, d) => n + d[k], 0);
  return (
    <Panel flush title={`Requests of the last ${API_LOG_DAYS} days`} actions={<Checkbox checked={errors} onChange={(e) => { setErrors(e.target.checked); setPage(1); }} label="Only refused or failed" />}>
      {q.isLoading ? <TableSkeleton cols={5} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <>
          <p className="border-b border-line px-4 py-2.5 text-[13px] text-ink-2">{count(sum('requests'))} requests, {count(sum('errors'))} refused or failed. Contents are never kept.</p>
          {!q.data!.items.length ? <EmptyState title="No requests" body="Requests made with your keys appear here." /> : (
            <Table>
              <thead><tr><Th>When</Th><Th>Key</Th><Th>Request</Th><Th align="right">Answer</Th><Th align="right">Time</Th></tr></thead>
              <tbody>{q.data!.items.map((r) => <Tr key={r.id}><Td className="text-ink-2">{dateTime(r.at)}</Td><Td>{r.key ?? '—'}</Td><Td className="font-mono text-[12px]">{r.method} {r.route}</Td><Td align="right" className={r.status >= 400 ? 'text-danger' : ''}>{r.status}</Td><Td align="right" className="text-ink-2">{r.durationMs} ms</Td></Tr>)}</tbody>
            </Table>
          )}
          <Pager page={page} total={q.data!.total} limit={q.data!.limit} onPage={setPage} />
        </>
      )}
    </Panel>
  );
}

function Guide() {
  const base = `${API_ORIGIN || window.location.origin}${PUBLIC_API_PATH}`;
  const code = 'overflow-x-auto rounded-control bg-sunken p-3 font-mono text-[12px]';
  return (
    <div className="flex flex-col gap-4 text-[13px]">
      <Panel title="Asking for data">
        <p>Send your key with every request, from your server. Never put it into a web page or an app: whoever reads it there can use it.</p>
        <pre className={`mt-2 ${code}`}>{`curl ${base}/customers?limit=50 \\\n  -H "Authorization: Bearer YOUR_KEY"`}</pre>
        <p className="mt-3">Amounts are in paise (100 is ₹1) and quantities in thousandths (1000 is one unit). A list returns <code>nextAfter</code>: send it back as <code>after</code> for the next part, until it is null. <code>updatedSince</code> takes a date and time.</p>
        <p className="mt-2">Answer 401 means the key does not work, 403 that it may not do this, 422 that something in the request is wrong, and 429 that there were too many requests; wait a minute, or for the next month if the message says so.</p>
      </Panel>
      <Panel flush title="What there is">
        <Table>
          <thead><tr><Th>Request</Th><Th>What it does</Th><Th>Filters</Th><Th>Right</Th></tr></thead>
          <tbody>{API_ENDPOINTS.map((e) => <Tr key={e.method + e.path}><Td className="font-mono text-[12px] whitespace-nowrap">{e.method} {e.path}</Td><Td>{e.summary}</Td><Td className="font-mono text-[12px] text-ink-2">{e.query ?? '—'}</Td><Td className="text-ink-2">{API_SCOPES[e.scope].label}</Td></Tr>)}</tbody>
        </Table>
      </Panel>
      <Panel title="Receiving webhooks">
        <p>Each message is a POST with JSON. Answer with any 2xx code within 10 seconds. Otherwise it is tried again over about a day. The same message can arrive twice: its <code>id</code> stays the same, so ignore one you have seen.</p>
        <p className="mt-2">Check that it is from us before you use it. The header <code>GDF-Signature</code> holds a time and a signature made with your secret:</p>
        <pre className={`mt-2 ${code}`}>{`const [t, v1] = header.match(/^t=(\\d+),v1=(\\w+)$/).slice(1);
const expected = crypto.createHmac('sha256', SECRET).update(t + '.' + rawBody).digest('hex');
const genuine = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1))
  && Math.abs(Date.now() / 1000 - Number(t)) < 300;`}</pre>
      </Panel>
    </div>
  );
}
