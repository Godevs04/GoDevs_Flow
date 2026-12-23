import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Crown, Heart, Percent, Save, Sparkles, Ticket, UserRound } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, EmptyState, ErrorState, Field, Input, PageHeader, Panel, PartyPicker, Select, Skeleton, StatTile, Table, TableSkeleton, Td, Th, Tr, pct, toast, type PartyLite } from '../../../ui';
import { hhmm, isoDay, type Appt, type Membership, type Pkg, type Stylist } from './shared';

interface Client {
  customer: PartyLite & { email?: string; createdAt?: string }; spentMinor: number; visits: number; favourites: { name: string; count: number }[];
  profile: { preferredStaffId?: string; preferredStaffName?: string; hairType?: string; skinType?: string; preferences?: string; sensitivities?: string; updatedByName?: string } | null;
  appointments: Appt[]; history: { invoiceId: string; number: string; date: string; name: string; kind: string; staffName?: string; totalMinor: number; packageSession: boolean }[];
  packages: Pkg[]; memberships: Membership[]; activeMembership: Membership | null;
}

export function SalonClientsPage() {
  const [params, setParams] = useSearchParams();
  const id = params.get('c');
  const [picked, setPicked] = useState<PartyLite | null>(null);
  return (
    <>
      <PageHeader title="Client history" description="Everything a stylist should know before the client sits down: past services, favourites, packages, membership and preferences." />
      <div className="mb-4 max-w-md"><PartyPicker kind="customers" value={picked} placeholder="Find a client by name or phone" onChange={(p) => { setPicked(p); if (p) setParams({ c: p.id }); }} /></div>
      {id ? <ClientView id={id} /> : <Panel><EmptyState icon={<UserRound className="size-6" />} title="Choose a client" body="Search above, or open a client from a booking in the stylist calendar." /></Panel>}
    </>
  );
}

function ClientView({ id }: { id: string }) {
  const r = useQuery({ queryKey: ['salon-client', id], queryFn: () => tenantApi.get<Client>(`/salon/clients/${id}`) });
  if (r.isLoading) return <Skeleton className="h-96 rounded-panel" />;
  if (r.isError) return <Panel><ErrorState error={r.error} onRetry={() => r.refetch()} /></Panel>;
  const c = r.data!;
  const upcoming = c.appointments.filter((a) => +new Date(a.start) > Date.now() && !['cancelled', 'no_show'].includes(a.status));
  const activePk = c.packages.filter((p) => p.status === 'active' && !p.expired);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[18px] font-semibold">{c.customer.name}</h2>
        {c.customer.phone && <Badge>{c.customer.phone}</Badge>}
        {c.activeMembership && <Badge tone="violet"><Crown className="size-3" />{c.activeMembership.name} until {date(c.activeMembership.endsAt)}</Badge>}
        {c.profile?.sensitivities && <Badge tone="danger">Sensitive: {c.profile.sensitivities}</Badge>}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <StatTile label="Visits billed" value={c.visits} icon={<Sparkles className="size-4" />} />
        <StatTile label="Total spent" tone="accent" value={money(c.spentMinor)} />
        <StatTile label="Sessions left" tone="warning" value={activePk.reduce((a, p) => a + p.items.reduce((b, i) => b + i.sessions - i.used, 0), 0)} sub={`${activePk.length} active package(s)`} icon={<Ticket className="size-4" />} />
        <StatTile label="Next visit" tone="neutral" value={upcoming.length ? date(upcoming.at(-1)!.start) : '—'} sub={upcoming.length ? `${hhmm(upcoming.at(-1)!.start)} with ${upcoming.at(-1)!.staffName ?? 'any stylist'}` : 'Nothing booked'} />
      </div>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1fr_360px]">
        <Panel title="Service history" flush>
          {!c.history.length ? <EmptyState title="No billed visits yet" /> : (
            <Table>
              <thead><tr><Th>Date</Th><Th>Item</Th><Th>Stylist</Th><Th align="right">Amount</Th><Th>Invoice</Th></tr></thead>
              <tbody>{c.history.map((h, i) => (
                <Tr key={`${h.invoiceId}-${i}`}>
                  <Td className="whitespace-nowrap">{date(h.date)}</Td>
                  <Td>{h.name}{h.kind === 'retail' && <Badge className="ml-1.5">Retail</Badge>}{h.kind === 'package' && <Badge tone="accent" className="ml-1.5">Package sale</Badge>}{h.kind === 'membership' && <Badge tone="violet" className="ml-1.5">Membership</Badge>}</Td>
                  <Td className="whitespace-nowrap">{h.staffName ?? '—'}</Td>
                  <Td align="right" className="tabular">{h.packageSession ? <span className="text-ink-3">prepaid</span> : money(h.totalMinor)}</Td>
                  <Td className="whitespace-nowrap"><Link to={`/app/sales/${h.invoiceId}`} className="text-brand hover:underline">{h.number}</Link></Td>
                </Tr>
              ))}</tbody>
            </Table>
          )}
        </Panel>
        <div className="space-y-4">
          <Preferences id={id} profile={c.profile} />
          <Panel title={<span className="inline-flex items-center gap-1.5"><Heart className="size-4 text-danger" />Favourites</span>}>
            {!c.favourites.length ? <p className="text-[13px] text-ink-3">Builds up from billed services.</p> : <ul className="space-y-1 text-[13px]">{c.favourites.map((f) => <li key={f.name} className="flex justify-between"><span>{f.name}</span><span className="text-ink-3">× {f.count}</span></li>)}</ul>}
          </Panel>
          <Panel title="Packages">
            {!c.packages.length ? <p className="text-[13px] text-ink-3">None bought.</p> : <ul className="space-y-2 text-[13px]">{c.packages.map((p) => (
              <li key={p.id}><p className="font-medium">{p.name} <span className="font-mono text-2xs text-ink-3">{p.number}</span></p>
                <p className="text-2xs text-ink-3">{p.items.map((i) => `${i.used}/${i.sessions} ${i.name}`).join(', ')} · {p.status === 'exhausted' ? 'used up' : p.expired ? 'expired' : `valid till ${date(p.expiresAt)}`}</p></li>
            ))}</ul>}
          </Panel>
          {!!upcoming.length && <Panel title="Upcoming bookings"><ul className="space-y-1 text-[13px]">{upcoming.map((a) => <li key={a.id}>{date(a.start)} {hhmm(a.start)} · {a.services.map((s) => s.name).join(', ')} · {a.staffName}</li>)}</ul></Panel>}
        </div>
      </div>
    </div>
  );
}

function Preferences({ id, profile }: { id: string; profile: Client['profile'] }) {
  const can = useCan();
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const staff = useQuery({ queryKey: ['salon-calendar-staff', branchId], queryFn: () => tenantApi.get<{ staff: Stylist[] }>('/salon/calendar', { branchId: branchId ?? undefined, date: isoDay(new Date()) }) });
  const [f, setF] = useState({ preferredStaffId: '', hairType: '', skinType: '', preferences: '', sensitivities: '' });
  useEffect(() => setF({ preferredStaffId: profile?.preferredStaffId ?? '', hairType: profile?.hairType ?? '', skinType: profile?.skinType ?? '', preferences: profile?.preferences ?? '', sensitivities: profile?.sensitivities ?? '' }), [profile]);
  const save = useMutation({
    mutationFn: () => tenantApi.put(`/salon/clients/${id}/profile`, { preferredStaffId: f.preferredStaffId || null, hairType: f.hairType || undefined, skinType: f.skinType || undefined, preferences: f.preferences || undefined, sensitivities: f.sensitivities || undefined }),
    onSuccess: () => { toast.success('Preferences saved'); void qc.invalidateQueries({ queryKey: ['salon-client', id] }); },
    onError: toast.error,
  });
  const edit = can('salon.client.edit');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Panel title="Preferences" actions={edit && <Button size="sm" icon={<Save className="size-3.5" />} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="Preferred stylist" className="col-span-2">{(p) => <Select {...p} disabled={!edit} value={f.preferredStaffId} onChange={set('preferredStaffId')}><option value="">No preference</option>{(staff.data?.staff ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}</Field>
        <Field label="Hair type" optional>{(p) => <Input {...p} disabled={!edit} value={f.hairType} placeholder="Wavy, dry" onChange={set('hairType')} />}</Field>
        <Field label="Skin type" optional>{(p) => <Input {...p} disabled={!edit} value={f.skinType} placeholder="Combination" onChange={set('skinType')} />}</Field>
        <Field label="Sensitivities" optional className="col-span-2" hint="Shown at checkout and booking">{(p) => <Input {...p} disabled={!edit} value={f.sensitivities} placeholder="e.g. ammonia hair colour" onChange={set('sensitivities')} />}</Field>
        <Field label="Notes" optional className="col-span-2">{(p) => <textarea id={p.id} disabled={!edit} rows={3} value={f.preferences} onChange={set('preferences')} className="w-full rounded-control border border-line-strong bg-solid/90 px-3 py-2 text-[13px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none disabled:bg-sunken" />}</Field>
      </div>
      {profile?.updatedByName && <p className="mt-2 text-2xs text-ink-3">Last updated by {profile.updatedByName}</p>}
    </Panel>
  );
}

interface CommRow { staffId: string; name: string; designation?: string; services: number; retail: number; redeemed: number; baseMinor: number; commissionMinor: number; byService: { name: string; count: number; baseMinor: number; rate: number; commissionMinor: number }[] }

export function SalonCommissionsPage() {
  const branchId = useTenant((s) => s.branchId);
  const now = new Date();
  const [from, setFrom] = useState(isoDay(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(isoDay(now));
  const [open, setOpen] = useState<string | null>(null);
  const r = useQuery({ queryKey: ['salon-commissions', branchId, from, to], queryFn: () => tenantApi.get<{ items: CommRow[] }>('/salon/commissions', { branchId: branchId ?? undefined, from, to }) });
  const total = r.data?.items.reduce((a, x) => a + x.commissionMinor, 0) ?? 0;
  return (
    <>
      <PageHeader title="Commissions" description="Worked out from the invoices in the period. Each service earns at its own rate (else the stylist's rate) on its value before GST; package sessions earn on their share of the package; returned items earn nothing."
        meta={r.data && <Badge tone="accent">{money(total)} payable</Badge>} />
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px]">
        From <Input aria-label="From" type="date" className="h-8 w-40" value={from} onChange={(e) => setFrom(e.target.value)} /> to <Input aria-label="To" type="date" className="h-8 w-40" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <Panel flush>
        {r.isLoading ? <TableSkeleton cols={6} /> : r.isError ? <ErrorState error={r.error} onRetry={() => r.refetch()} /> : !r.data!.items.length ? <EmptyState icon={<Percent className="size-6" />} title="No stylist-attributed sales in this period" /> : (
          <Table>
            <thead><tr><Th /><Th>Stylist</Th><Th align="right">Services</Th><Th align="right">from packages</Th><Th align="right">Retail</Th><Th align="right">Commissionable value</Th><Th align="right">Commission</Th></tr></thead>
            <tbody>{r.data!.items.map((x) => (
              <Fragment key={x.staffId}>
                <Tr onClick={() => setOpen(open === x.staffId ? null : x.staffId)}>
                  <Td className="w-8">{open === x.staffId ? <ChevronDown className="size-4 text-ink-3" /> : <ChevronRight className="size-4 text-ink-3" />}</Td>
                  <Td className="font-medium">{x.name}<p className="text-2xs font-normal text-ink-3">{x.designation}</p></Td>
                  <Td align="right">{x.services}</Td><Td align="right">{x.redeemed}</Td><Td align="right">{x.retail}</Td>
                  <Td align="right" className="tabular">{money(x.baseMinor)}</Td><Td align="right" className="font-semibold tabular">{money(x.commissionMinor)}</Td>
                </Tr>
                {open === x.staffId && x.byService.map((s) => (
                  <tr key={s.name} className="bg-sunken/40 text-[12.5px]"><td /><td className="py-1.5 pl-6 text-ink-2">{s.name} <span className="text-ink-3">· {pct(s.rate)}</span></td><td className="text-right">{s.count}</td><td /><td /><td className="text-right tabular">{money(s.baseMinor)}</td><td className="pr-4 text-right tabular">{money(s.commissionMinor)}</td></tr>
                ))}
              </Fragment>
            ))}</tbody>
          </Table>
        )}
      </Panel>
    </>
  );
}
