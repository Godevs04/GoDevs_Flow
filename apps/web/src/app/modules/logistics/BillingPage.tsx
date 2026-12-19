import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, ReceiptText, Settings2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Skeleton, Table, TableSkeleton, Td, Th, Tr, toast } from '../../../ui';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, type BillQuote, type PayRow } from '../restaurant/payments';
import { kg, SHIP_LABEL, SHIP_TONE, TERMS_LABEL, type Shipment } from './shared';

interface Payer { customerId: string; name: string; shipments: number; delivered: number; freightMinor: number; terms: string[]; oldest: string; customer: { balanceMinor?: number; creditLimitMinor?: number; gstin?: string; phone?: string } | null }
interface Settings { freightTaxRate: number; reverseCharge: boolean; invoiceNote?: string; sac: string }

export function FreightBillingPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const [payer, setPayer] = useState<Payer | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settings = useQuery({ queryKey: ['logistics', 'settings'], queryFn: () => tenantApi.get<Settings>('/logistics/settings') });
  const payers = useQuery({ queryKey: ['logistics', 'unbilled', branchId], queryFn: () => tenantApi.get<{ items: Payer[] }>('/logistics/billing/unbilled', { branchId: branchId ?? undefined }) });
  const items = payers.data?.items ?? [];
  useEffect(() => { if (payer && !items.some((p) => p.customerId === payer.customerId)) setPayer(items[0] ?? null); else if (!payer && items.length) setPayer(items[0]!); }, [payers.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = settings.data;
  return (
    <>
      <PageHeader title="Freight billing" description="Raise GST invoices for freight — one LR at a time, or one consolidated invoice for many consignments of the same paying party."
        meta={<>{s && <Badge tone="violet">{s.reverseCharge ? 'Reverse charge — tax 0% on invoice' : `GST ${s.freightTaxRate / 100}% · SAC ${s.sac}`}</Badge>}{payers.data && <Badge tone="brand">{money(items.reduce((a, p) => a + p.freightMinor, 0))} unbilled</Badge>}</>}
        actions={can('logistics.freight.configure') && <Button icon={<Settings2 className="size-4" />} onClick={() => setSettingsOpen(true)}>Tax settings</Button>} />
      {payers.isError ? <Panel><ErrorState error={payers.error} onRetry={() => payers.refetch()} /></Panel> : (
        <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <Panel title="Unbilled by paying party" flush>
            {payers.isLoading ? <div className="space-y-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}</div> : !items.length ? (
              <EmptyState icon={<ReceiptText className="size-6" />} title="Everything is billed" body="Shipments appear here until their freight is invoiced." />
            ) : (
              <ul className="max-h-[70vh] divide-y divide-line overflow-y-auto" role="listbox" aria-label="Paying parties">
                {items.map((p) => (
                  <li key={p.customerId}>
                    <button role="option" aria-selected={payer?.customerId === p.customerId} onClick={() => setPayer(p)} className={cn('w-full px-4 py-2.5 text-left transition', payer?.customerId === p.customerId ? 'bg-brand-soft/70' : 'hover:bg-white/60')}>
                      <span className="flex justify-between gap-2 text-[13px]"><b className="truncate font-medium">{p.name}</b><span className="tabular">{money(p.freightMinor)}</span></span>
                      <span className="block text-2xs text-ink-3">{p.shipments} LR · {p.delivered} delivered · {p.terms.map((t) => TERMS_LABEL[t]).join(', ')} · since {date(p.oldest)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {payer ? <PayerShipments payer={payer} /> : <Panel><p className="py-10 text-center text-[13px] text-ink-3">{payers.isLoading ? 'Loading…' : 'Pick a party to bill.'}</p></Panel>}
        </div>
      )}
      {settingsOpen && s && <SettingsDialog s={s} onClose={() => setSettingsOpen(false)} />}
    </>
  );
}

function PayerShipments({ payer }: { payer: Payer }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const list = useQuery({ queryKey: ['logistics', 'shipments', 'unbilled', payer.customerId, branchId], queryFn: () => tenantApi.get<{ items: Shipment[] }>('/logistics/shipments', { billTo: payer.customerId, unbilled: '1', branchId: branchId ?? undefined, status: 'booked,picked_up,in_transit,delivered,failed,returned', limit: 200 }) });
  const [sel, setSel] = useState<string[]>([]);
  useEffect(() => setSel((list.data?.items ?? []).filter((s) => s.status === 'delivered').map((s) => s._id)), [list.data]);
  const [quote, setQuote] = useState<BillQuote | null>(null);
  const [rows, setRows] = useState<PayRow[]>([{ method: 'bank', amountMinor: 0 }]);
  const [key, setKey] = useState(newKey);
  const [done, setDone] = useState<{ _id: string; number: string; totalMinor: number } | null>(null);
  const preview = useMutation({
    mutationFn: () => tenantApi.post<BillQuote>('/logistics/billing/consolidated', { customerId: payer.customerId, shipmentIds: sel, payments: [], preview: true }),
    onSuccess: (q) => (setQuote(q), setRows([{ method: 'bank', amountMinor: 0 }]), setKey(newKey())), onError: toast.error,
  });
  const bill = useMutation({
    mutationFn: () => tenantApi.post<{ _id: string; number: string; totalMinor: number }>('/logistics/billing/consolidated', { customerId: payer.customerId, shipmentIds: sel, payments: toPayments(rows, quote!.totalMinor).payments }, { 'idempotency-key': key }),
    onSuccess: (r) => (setQuote(null), setDone(r), toast.success(`Invoice ${r.number} created`), qc.invalidateQueries({ queryKey: ['logistics'] })), onError: toast.error,
  });
  const items = list.data?.items ?? [];
  const total = items.filter((s) => sel.includes(s._id)).reduce((a, s) => a + s.freightMinor + s.otherChargesMinor, 0);
  const c = payer.customer;
  return (
    <Panel flush title={payer.name} actions={<span className="text-[12px] text-ink-3">{c?.gstin ? `GSTIN ${c.gstin} · ` : ''}Balance {money(c?.balanceMinor ?? 0)}{c?.creditLimitMinor ? ` of ${money(c.creditLimitMinor)} limit` : ' · no credit limit'}</span>}>
      {list.isLoading ? <TableSkeleton rows={5} cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : (
        <>
          <Table>
            <thead><tr><Th className="w-10"><input type="checkbox" className="size-4 accent-brand" aria-label="Select all" checked={!!items.length && sel.length === items.length} onChange={(e) => setSel(e.target.checked ? items.map((s) => s._id) : [])} /></Th><Th>LR</Th><Th>Date</Th><Th>Route</Th><Th align="right">Weight</Th><Th>Status</Th><Th align="right">Freight</Th></tr></thead>
            <tbody>
              {items.map((s) => (
                <Tr key={s._id}>
                  <Td><input type="checkbox" className="size-4 accent-brand" aria-label={`Bill LR ${s.number}`} checked={sel.includes(s._id)} onChange={(e) => setSel(e.target.checked ? [...sel, s._id] : sel.filter((x) => x !== s._id))} /></Td>
                  <Td className="font-mono text-[12px] whitespace-nowrap"><Link to={`/app/logistics/shipments?id=${s._id}`} className="hover:text-brand">{s.number}</Link></Td>
                  <Td className="whitespace-nowrap text-ink-2">{date(s.date)}</Td>
                  <Td><span className="whitespace-nowrap">{s.origin} → {s.destination}</span><span className="block truncate text-2xs text-ink-3">to {s.consignee.name}</span></Td>
                  <Td align="right" className="whitespace-nowrap">{kg(s.chargedWeightGrams)}</Td>
                  <Td><Badge tone={SHIP_TONE[s.status]}>{SHIP_LABEL[s.status]}</Badge></Td>
                  <Td align="right">{money(s.freightMinor + s.otherChargesMinor)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-3">
            <span className="text-[13px]">{sel.length} selected · <b className="tabular">{money(total)}</b> before GST <span className="text-ink-3">(delivered consignments are pre-selected)</span></span>
            <span className="flex gap-2">
              {done && <Link to={`/app/sales/${done._id}`}><Button icon={<ExternalLink className="size-4" />}>Open {done.number}</Button></Link>}
              <Button variant="primary" disabled={!sel.length} loading={preview.isPending} onClick={() => preview.mutate()}>{sel.length > 1 ? `Consolidated invoice for ${sel.length} LR` : 'Invoice'}</Button>
            </span>
          </div>
        </>
      )}
      <Dialog open={Boolean(quote)} onClose={() => setQuote(null)} wide title={`Invoice ${payer.name}`} footer={<><Button onClick={() => setQuote(null)}>Cancel</Button><Button variant="primary" loading={bill.isPending} onClick={() => bill.mutate()}>Create GST invoice</Button></>}>
        {quote && (
          <div className="space-y-3">
            <div className="rounded-[12px] bg-sunken/70 p-3"><QuoteBreakup q={quote} label="Invoice total" /></div>
            <PaymentsEditor rows={rows} onChange={setRows} dueMinor={quote.totalMinor} />
            <p className="text-2xs text-ink-3">Leave the amount at zero to put the whole invoice on {payer.name}'s account (needs a credit limit or approval). One line per LR is printed on the invoice.</p>
          </div>
        )}
      </Dialog>
    </Panel>
  );
}

function SettingsDialog({ s, onClose }: { s: Settings; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ rate: String(s.freightTaxRate / 100), rc: s.reverseCharge, note: s.invoiceNote ?? '', sac: s.sac });
  const save = useMutation({
    mutationFn: () => tenantApi.put('/logistics/settings', { freightTaxRate: Math.round(Number(f.rate) * 100), reverseCharge: f.rc, invoiceNote: f.note || undefined, sac: f.sac }),
    onSuccess: () => (toast.success('Freight tax settings saved'), qc.invalidateQueries({ queryKey: ['logistics'] }), onClose()), onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title="Freight tax settings" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-3">
        <p className="text-[12.5px] text-ink-3">Set these with your tax adviser. The rate and treatment that apply to goods transport depend on your registration and your customers; the software applies what you configure here.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="GST rate on freight (%)">{(p) => <Input {...p} inputMode="decimal" disabled={f.rc} value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value.replace(/[^\d.]/g, '') })} />}</Field>
          <Field label="SAC">{(p) => <Input {...p} inputMode="numeric" value={f.sac} onChange={(e) => setF({ ...f, sac: e.target.value.replace(/\D/g, '') })} />}</Field>
        </div>
        <Checkbox label="Invoices are issued under reverse charge (no tax charged on the invoice)" checked={f.rc} onChange={(e) => setF({ ...f, rc: e.target.checked })} />
        <Field label="Note printed on freight invoices" optional={!f.rc} hint={f.rc ? 'Required with reverse charge — use the wording your adviser gives you' : undefined}>{(p) => <Input {...p} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />}</Field>
      </div>
    </Dialog>
  );
}
