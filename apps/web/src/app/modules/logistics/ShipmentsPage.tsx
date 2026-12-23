import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ExternalLink, PackagePlus, Plus, Printer, Receipt, Signature } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, dateTime, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import {
  Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Pager, Panel, PartyPicker, SearchInput, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, toast, useDebounced, type PartyLite,
} from '../../../ui';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, useBillQuote, type PayRow } from '../restaurant/payments';
import { kg, PodDialog, SHIP_LABEL, SHIP_TONE, TERMS_LABEL, type Shipment } from './shared';

const TABS = [
  { value: 'open', label: 'Open', status: 'booked,picked_up,in_transit,failed' },
  { value: 'booked', label: 'Awaiting dispatch', status: 'booked' },
  { value: 'in_transit', label: 'In transit', status: 'picked_up,in_transit' },
  { value: 'delivered', label: 'Delivered', status: 'delivered' },
  { value: 'exceptions', label: 'Failed & returned', status: 'failed,returned' },
  { value: 'all', label: 'All', status: '' },
] as const;
type Tab = (typeof TABS)[number]['value'];

export function ShipmentsPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>('open');
  const [q, setQ] = useState('');
  const [pageNo, setPage] = useState(1);
  const dq = useDebounced(q);
  useEffect(() => setPage(1), [dq, tab]);
  const list = useQuery({
    queryKey: ['logistics', 'shipments', branchId, tab, dq, pageNo],
    queryFn: () => tenantApi.get<{ items: Shipment[]; total: number; limit: number; counts: Record<string, number> }>('/logistics/shipments', { branchId: branchId ?? undefined, status: TABS.find((t) => t.value === tab)!.status || undefined, q: dq, page: pageNo, limit: 50 }),
  });
  const counts = list.data?.counts ?? {};
  const openId = params.get('id');
  const booking = params.get('book') === '1';
  return (
    <>
      <PageHeader title="Shipments" description="Consignment notes (LR): consignor, consignee, packages, weight, declared value and freight terms. Track every LR to proof of delivery and the freight invoice."
        meta={<><Badge tone="info">{counts.booked ?? 0} awaiting dispatch</Badge><Badge tone="brand">{(counts.in_transit ?? 0) + (counts.picked_up ?? 0)} in transit</Badge>{!!counts.failed && <Badge tone="danger">{counts.failed} failed</Badge>}</>}
        actions={can('logistics.shipment.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ book: '1' })}>Book shipment</Button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={tab} onChange={setTab} items={TABS.map((t) => ({ value: t.value, label: t.label }))} />
        <SearchInput value={q} onChange={setQ} placeholder="LR no., party, city, invoice, e-way bill" className="w-72" />
      </div>
      <Panel flush>
        {list.isLoading ? <TableSkeleton rows={8} cols={8} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data!.items.length ? (
          <EmptyState icon={<PackagePlus className="size-6" />} title={dq ? 'No shipment matches' : 'No shipments here'} body="Book a consignment when goods are handed over at the godown or picked up."
            action={!dq && can('logistics.shipment.create') && <Button variant="primary" onClick={() => setParams({ book: '1' })}>Book shipment</Button>} />
        ) : (
          <>
            <Table>
              <thead><tr><Th>LR</Th><Th>Date</Th><Th>Route</Th><Th>Consignor → consignee</Th><Th align="right">Pkgs / weight</Th><Th>Terms</Th><Th align="right">Freight</Th><Th>Status</Th></tr></thead>
              <tbody>
                {list.data!.items.map((s) => (
                  <Tr key={s.id} onClick={() => setParams({ id: s.id })}>
                    <Td className="font-mono text-[12px] whitespace-nowrap">{s.number}</Td>
                    <Td className="whitespace-nowrap text-ink-2">{date(s.date)}</Td>
                    <Td><span className="inline-flex items-center gap-1 font-medium">{s.origin}<ArrowRight className="size-3 text-ink-3" />{s.destination}</span></Td>
                    <Td className="max-w-[260px]"><span className="block truncate">{s.consignor.name}</span><span className="block truncate text-2xs text-ink-3">to {s.consignee.name}</span></Td>
                    <Td align="right">{s.packages}<span className="block text-2xs text-ink-3">{kg(s.chargedWeightGrams)}</span></Td>
                    <Td><Badge tone={s.freightTerms === 'to_pay' ? 'warning' : s.freightTerms === 'billed' ? 'violet' : 'positive'}>{TERMS_LABEL[s.freightTerms]}</Badge></Td>
                    <Td align="right">{money(s.freightMinor + s.otherChargesMinor)}{s.invoiceNumber && <span className="block text-2xs text-positive">billed</span>}</Td>
                    <Td><Badge tone={SHIP_TONE[s.status]}>{SHIP_LABEL[s.status]}</Badge>{s.tripNumber && <span className="block font-mono text-2xs text-ink-3">{s.tripNumber.split('/').pop()}</span>}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <div className="p-3"><Pager page={pageNo} total={list.data!.total} limit={list.data!.limit} onPage={setPage} /></div>
          </>
        )}
      </Panel>
      {booking && <BookShipment onClose={() => setParams({})} onBooked={(id) => setParams({ id })} />}
      <ShipmentDrawer id={openId} onClose={() => setParams({})} />
    </>
  );
}

function PartyFields({ label, party, setParty, f, set, error }: { label: string; party: PartyLite | null; setParty: (p: PartyLite | null) => void; f: { name: string; phone: string; city: string; address: string; gstin: string }; set: (p: Partial<typeof f>) => void; error?: string }) {
  return (
    <fieldset className="rounded-control border border-line p-3">
      <legend className="px-1 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">{label}</legend>
      <Field label="Existing party" optional error={error}>{(p) => <PartyPicker kind="customers" id={p.id} value={party} onChange={setParty} placeholder="Search name or phone" />}</Field>
      {!party && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Input aria-label={`${label} name`} placeholder="Name" value={f.name} onChange={(e) => set({ name: e.target.value })} />
          <Input aria-label={`${label} phone`} placeholder="Phone" inputMode="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
          <Input aria-label={`${label} GSTIN`} placeholder="GSTIN (optional)" className="uppercase" value={f.gstin} onChange={(e) => set({ gstin: e.target.value })} />
          <Input aria-label={`${label} city`} placeholder="City" value={f.city} onChange={(e) => set({ city: e.target.value })} />
        </div>
      )}
      <Input aria-label={`${label} address`} className="mt-2" placeholder="Pickup / delivery address (optional)" value={f.address} onChange={(e) => set({ address: e.target.value })} />
    </fieldset>
  );
}

function BookShipment({ onClose, onBooked }: { onClose: () => void; onBooked: (id: string) => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const blankParty = { name: '', phone: '', city: '', address: '', gstin: '' };
  const [cnor, setCnor] = useState<PartyLite | null>(null);
  const [cnee, setCnee] = useState<PartyLite | null>(null);
  const [billTo, setBillTo] = useState<PartyLite | null>(null);
  const [a, setA] = useState(blankParty);
  const [b, setB] = useState(blankParty);
  const [f, setF] = useState({ origin: '', destination: '', packages: '1', packaging: 'boxes', description: '', weightKg: '', chargedKg: '', declared: null as number | null, invoiceRef: '', ewayBillNo: '', terms: 'paid', freight: null as number | null, other: null as number | null, expectedBy: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const grams = (s: string) => Math.round((Number(s) || 0) * 1000);
  const party = (p: PartyLite | null, x: typeof blankParty) => (p ? { customerId: p.id, address: x.address || undefined } : { name: x.name || undefined, phone: x.phone || undefined, city: x.city || undefined, address: x.address || undefined, gstin: x.gstin || undefined });
  const book = useMutation({
    mutationFn: () => tenantApi.post<Shipment>('/logistics/shipments', {
      branchId, consignor: party(cnor, a), consignee: party(cnee, b), origin: f.origin, destination: f.destination, packages: Number(f.packages) || 0, packaging: f.packaging || undefined, description: f.description || undefined,
      weightGrams: grams(f.weightKg), chargedWeightGrams: f.chargedKg ? grams(f.chargedKg) : undefined, declaredValueMinor: f.declared ?? 0, invoiceRef: f.invoiceRef || undefined, ewayBillNo: f.ewayBillNo || undefined,
      freightTerms: f.terms, billToCustomerId: f.terms === 'billed' ? billTo?.id : undefined, freightMinor: f.freight ?? 0, otherChargesMinor: f.other ?? 0, expectedBy: f.expectedBy || undefined,
    }),
    onSuccess: (s) => (toast.success(`LR ${s.number} booked`), qc.invalidateQueries({ queryKey: ['logistics'] }), onBooked(s.id)),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : setErrors({}), toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} width={720} title="Book shipment" subtitle="The LR number is issued when you save."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!branchId} loading={book.isPending} onClick={() => book.mutate()}>Book & issue LR</Button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <PartyFields label="Consignor" party={cnor} setParty={setCnor} f={a} set={(p) => setA({ ...a, ...p })} error={errors.consignor} />
          <PartyFields label="Consignee" party={cnee} setParty={setCnee} f={b} set={(p) => setB({ ...b, ...p })} error={errors.consignee} />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="From" error={errors.origin}>{(p) => <Input {...p} value={f.origin} onChange={(e) => set({ origin: e.target.value })} placeholder="Salem" />}</Field>
          <Field label="To" error={errors.destination}>{(p) => <Input {...p} value={f.destination} onChange={(e) => set({ destination: e.target.value })} placeholder="Chennai" />}</Field>
          <Field label="Expected by" optional>{(p) => <Input {...p} type="date" value={f.expectedBy} onChange={(e) => set({ expectedBy: e.target.value })} />}</Field>
          <Field label="Packages" error={errors.packages}>{(p) => <Input {...p} inputMode="numeric" value={f.packages} onChange={(e) => set({ packages: e.target.value.replace(/\D/g, '') })} />}</Field>
          <Field label="Packing">{(p) => <Select {...p} value={f.packaging} onChange={(e) => set({ packaging: e.target.value })}>{['boxes', 'bags', 'bales', 'drums', 'pallets', 'rolls', 'loose'].map((x) => <option key={x}>{x}</option>)}</Select>}</Field>
          <Field label="Said to contain" optional>{(p) => <Input {...p} value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder="Cotton yarn" />}</Field>
          <Field label="Actual weight (kg)" error={errors.weightGrams}>{(p) => <Input {...p} inputMode="decimal" value={f.weightKg} onChange={(e) => set({ weightKg: e.target.value.replace(/[^\d.]/g, '') })} />}</Field>
          <Field label="Charged weight (kg)" optional hint="Defaults to actual">{(p) => <Input {...p} inputMode="decimal" value={f.chargedKg} onChange={(e) => set({ chargedKg: e.target.value.replace(/[^\d.]/g, '') })} />}</Field>
          <Field label="Declared value" optional>{(p) => <MoneyInput {...p} value={f.declared} onChange={(v) => set({ declared: v })} />}</Field>
          <Field label="Party invoice no." optional>{(p) => <Input {...p} value={f.invoiceRef} onChange={(e) => set({ invoiceRef: e.target.value })} />}</Field>
          <Field label="E-way bill no." optional>{(p) => <Input {...p} inputMode="numeric" value={f.ewayBillNo} onChange={(e) => set({ ewayBillNo: e.target.value })} />}</Field>
        </div>
        <fieldset className="rounded-control border border-line p-3">
          <legend className="px-1 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Freight</legend>
          <div className="mb-3 flex rounded-control bg-sunken p-0.5 text-[13px]" role="radiogroup" aria-label="Freight terms">
            {(['paid', 'to_pay', 'billed'] as const).map((t) => <button key={t} type="button" role="radio" aria-checked={f.terms === t} onClick={() => set({ terms: t })} className={`h-8 flex-1 rounded-[8px] font-medium ${f.terms === t ? 'bg-solid text-brand' : 'text-ink-3'}`}>{TERMS_LABEL[t]}</button>)}
          </div>
          <p className="mb-2 text-[12px] text-ink-3">{f.terms === 'paid' ? 'The consignor pays at booking.' : f.terms === 'to_pay' ? 'The consignee pays on delivery.' : 'Billed to the account later, usually on a monthly consolidated invoice.'}</p>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Freight (before GST)" error={errors.freightMinor}>{(p) => <MoneyInput {...p} value={f.freight} onChange={(v) => set({ freight: v })} />}</Field>
            <Field label="Other charges" optional hint="Loading, door delivery">{(p) => <MoneyInput {...p} value={f.other} onChange={(v) => set({ other: v })} />}</Field>
            {f.terms === 'billed' && <Field label="Bill to account" optional hint="Defaults to consignor">{(p) => <PartyPicker kind="customers" id={p.id} value={billTo} onChange={setBillTo} />}</Field>}
          </div>
        </fieldset>
      </div>
    </Drawer>
  );
}

function ShipmentDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const res = useQuery({ queryKey: ['logistics', 'shipment', id], queryFn: () => tenantApi.get<{ shipment: Shipment; trip: { id: string; number: string; vehicleNo: string; driverName: string; status: string } | null }>(`/logistics/shipments/${id}`), enabled: Boolean(id) });
  const s = res.data?.shipment;
  const [pod, setPod] = useState(false);
  const [bill, setBill] = useState(false);
  const status = useMutation({
    mutationFn: (body: { status: string; note?: string }) => tenantApi.post(`/logistics/shipments/${id}/status`, body),
    onSuccess: () => (toast.success('Shipment updated'), qc.invalidateQueries({ queryKey: ['logistics'] })), onError: toast.error,
  });
  return (
    <Drawer open={Boolean(id)} onClose={onClose} width={640} title={s ? s.number : 'Shipment'} subtitle={s ? `${s.origin} → ${s.destination} · booked ${date(s.date)}` : undefined}
      footer={s && <>
        {s.status === 'booked' && !s.invoiceId && can('logistics.shipment.void') && <Button variant="danger" className="mr-auto" onClick={() => status.mutate({ status: 'cancelled', note: 'Cancelled at booking desk' })}>Cancel LR</Button>}
        {s.status === 'failed' && can('logistics.trip.edit') && <><Button onClick={() => status.mutate({ status: 'booked', note: 'Re-attempt on next trip' })}>Re-attempt</Button><Button onClick={() => status.mutate({ status: 'returned', note: 'Returned to consignor' })}>Mark returned</Button></>}
        {s.status === 'in_transit' && can('logistics.trip.edit') && <Button variant="primary" icon={<Signature className="size-4" />} onClick={() => setPod(true)}>Record delivery</Button>}
        {!s.invoiceId && s.status !== 'cancelled' && can('logistics.freight.create') && <Button icon={<Receipt className="size-4" />} onClick={() => setBill(true)}>Invoice freight</Button>}
        {s.invoiceId && <Link to={`/app/sales/${s.invoiceId}`}><Button icon={<ExternalLink className="size-4" />}>Invoice {s.invoiceNumber}</Button></Link>}
        {s.status !== 'cancelled' && <Link to={`/app/logistics/shipments/${s.id}/print`}><Button icon={<Printer className="size-4" />}>Print LR</Button></Link>}
      </>}>
      {res.isLoading ? <TableSkeleton rows={6} cols={2} /> : res.isError ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : s && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-1.5"><Badge tone={SHIP_TONE[s.status]}>{SHIP_LABEL[s.status]}</Badge><Badge tone="violet">{TERMS_LABEL[s.freightTerms]}</Badge>{res.data!.trip && <Link to={`/app/logistics/trips/${res.data!.trip.id}`}><Badge tone="brand">Trip {res.data!.trip.number} · {res.data!.trip.vehicleNo}</Badge></Link>}</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[['Consignor', s.consignor], ['Consignee', s.consignee]].map(([l, p]) => {
              const x = p as Shipment['consignor'];
              return <div key={l as string} className="rounded-control bg-sunken/60 p-3 text-[13px]"><p className="text-2xs font-semibold text-ink-3 uppercase">{l as string}</p><p className="font-medium">{x.name}</p><p className="text-ink-3">{[x.phone, x.gstin, x.address, x.city].filter(Boolean).join(' · ')}</p></div>;
            })}
          </div>
          <Meta items={[
            ['Packages', `${s.packages} ${s.packaging ?? ''}${s.description ? ` — ${s.description}` : ''}`], ['Weight', `${kg(s.weightGrams)} actual · ${kg(s.chargedWeightGrams)} charged`],
            ['Declared value', money(s.declaredValueMinor)], ['Party invoice / e-way bill', [s.invoiceRef, s.ewayBillNo].filter(Boolean).join(' · ') || '—'],
            ['Freight', `${money(s.freightMinor)}${s.otherChargesMinor ? ` + ${money(s.otherChargesMinor)} other` : ''} before GST`], ['Paid by', s.billToName ?? '—'],
          ]} />
          {s.pod && (
            <section className="rounded-control bg-positive-soft/60 p-3 text-[13px]">
              <h3 className="flex items-center gap-1.5 font-semibold text-positive"><Signature className="size-4" />Proof of delivery</h3>
              <p>Received by <b>{s.pod.receiverName}</b>{s.pod.receiverPhone ? ` (${s.pod.receiverPhone})` : ''} on {dateTime(s.pod.at)}{s.pod.packagesReceived != null ? ` · ${s.pod.packagesReceived} of ${s.packages} packages` : ''}</p>
              {s.pod.remarks && <p className="text-ink-3">{s.pod.remarks}</p>}<p className="text-2xs text-ink-3">Recorded by {s.pod.recordedBy}</p>
            </section>
          )}
          {s.failReason && s.status !== 'delivered' && <p className="rounded-control bg-danger-soft/60 p-3 text-[13px] text-danger">Delivery failed: {s.failReason}</p>}
          <section>
            <h3 className="mb-2 text-[13px] font-semibold">Tracking</h3>
            <ol className="space-y-2">{[...s.history].reverse().map((h, i) => <li key={i} className="flex gap-2 text-[12.5px]"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand" /><span><b className="font-medium">{SHIP_LABEL[h.status] ?? h.status}</b> <span className="text-ink-3">· {h.by} · {dateTime(h.at)}</span>{h.note && <span className="block text-ink-3">{h.note}</span>}</span></li>)}</ol>
          </section>
        </div>
      )}
      {s && pod && <PodDialog shipment={s} onClose={() => setPod(false)} />}
      {s && bill && <InvoiceDialog shipment={s} onClose={() => setBill(false)} />}
    </Drawer>
  );
}

function InvoiceDialog({ shipment, onClose }: { shipment: Shipment; onClose: () => void }) {
  const qc = useQueryClient();
  const quote = useBillQuote(`/logistics/shipments/${shipment.id}/invoice`, {});
  const due = quote.data?.totalMinor ?? 0;
  const [rows, setRows] = useState<PayRow[]>([{ method: shipment.freightTerms === 'billed' ? 'bank' : 'cash', amountMinor: shipment.freightTerms === 'billed' ? 0 : due }]);
  useEffect(() => setRows((r) => (r.length === 1 && shipment.freightTerms !== 'billed' ? [{ ...r[0]!, amountMinor: due }] : r)), [due, shipment.freightTerms]);
  const [key] = useState(newKey);
  const save = useMutation({
    mutationFn: () => tenantApi.post<{ id: string; number: string }>(`/logistics/shipments/${shipment.id}/invoice`, { payments: toPayments(rows, due).payments }, { 'idempotency-key': key }),
    onSuccess: (r) => (toast.success(`Invoice ${r.number} created`), qc.invalidateQueries({ queryKey: ['logistics'] }), onClose()), onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} wide title={`Freight invoice · ${shipment.number}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!quote.data} loading={save.isPending} onClick={() => save.mutate()}>Create GST invoice</Button></>}>
      <div className="space-y-3">
        <p className="text-[13px]">Billed to <b>{shipment.billToName}</b> ({(TERMS_LABEL[shipment.freightTerms] ?? '').toLowerCase()}).</p>
        <div className="rounded-control bg-sunken/70 p-3"><QuoteBreakup q={quote.data} label="Invoice total" /></div>
        <PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} />
        <p className="text-2xs text-ink-3">GST rate and SAC come from Freight billing settings. Anything not collected goes on the party's account (within their credit limit).</p>
      </div>
    </Dialog>
  );
}
