import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Button, Drawer, Field, Input, MoneyInput, Select, toast, useDebounced } from '../../../ui';
import { type BillQuote, PaymentsEditor, type PayRow, QuoteBreakup, newKey, toPayments } from '../restaurant/payments';
import { type Lead, type Partner, type Project, type Unit, pct, sqft, unitLabel } from './shared';

interface Preview extends BillQuote { agreementValueMinor: number; schedule: { key: string; label: string; shareRate: number; amountMinor: number }[] }

/**
 * Books a unit for a buyer. The server locks the unit (only available, lapsed-hold, or held-for-this-lead units),
 * raises the booking-amount demand note and records what was paid now; any balance stays on the buyer's account.
 */
export function BookingDrawer({ open, onClose, unit, project, lead }: { open: boolean; onClose: () => void; unit: Unit | null; project: Project | null; lead?: Lead | null }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const can = useCan();
  const meta = useQuery({ queryKey: ['re-leads-meta'], queryFn: () => tenantApi.get<{ staff: { _id: string; name: string }[]; partners: Partner[] }>('/re/leads', { q: '__none__' }), enabled: open && can('real-estate.lead.view'), staleTime: 60_000 });
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [salesPersonId, setSales] = useState('');
  const [partnerId, setPartner] = useState('');
  const [discount, setDiscount] = useState<number | null>(0);
  const [bookingAmount, setBookingAmount] = useState<number | null>(null);
  const [rows, setRows] = useState<PayRow[]>([{ method: 'bank', amountMinor: null }]);
  const [notes, setNotes] = useState('');
  const [key, setKey] = useState(newKey);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setName(lead?.name ?? ''); setPhone(lead?.phone ?? ''); setSales(lead?.assignedTo ?? ''); setPartner(lead?.channelPartnerId ?? '');
    setDiscount(0); setBookingAmount(project?.defaultBookingAmountMinor || null); setRows([{ method: 'bank', amountMinor: null }]); setNotes(''); setErrors({}); setKey(newKey());
  }, [open, lead, project, unit?._id]);
  const body = { unitId: unit?._id, discountMinor: discount ?? 0, bookingAmountMinor: bookingAmount ?? 0 };
  const dbody = useDebounced(body, 300);
  const quote = useQuery({
    queryKey: ['re-booking-quote', dbody],
    queryFn: () => tenantApi.post<Preview>('/re/bookings', { ...dbody, preview: true }),
    enabled: open && !!unit && (dbody.bookingAmountMinor ?? 0) > 0,
    placeholderData: (p) => p, retry: false,
  });
  const total = quote.data?.totalMinor ?? 0;
  const firstQuote = quote.data?.totalMinor;
  useEffect(() => { if (firstQuote) setRows((r) => (r.length === 1 && r[0]!.amountMinor == null ? [{ ...r[0]!, amountMinor: firstQuote }] : r)); }, [firstQuote]);
  const book = useMutation({
    mutationFn: () => tenantApi.post<{ _id: string; number: string }>('/re/bookings', {
      ...body, leadId: lead?._id, customer: { name, phone }, salesPersonId: salesPersonId || undefined, channelPartnerId: partnerId || undefined, notes: notes || undefined,
      payments: toPayments(rows).payments,
    }, { 'Idempotency-Key': key }),
    onSuccess: (b) => {
      toast.success(`Booking ${b.number} created`);
      for (const k of ['re-units', 're-projects', 're-leads', 're-bookings']) void qc.invalidateQueries({ queryKey: [k] });
      onClose();
      void navigate(`/app/re-bookings/${b._id}`);
    },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); if (e instanceof ApiError && e.code === 'CONFLICT') void qc.invalidateQueries({ queryKey: ['re-units'] }); },
  });
  const paid = rows.reduce((a, r) => a + (r.amountMinor ?? 0), 0);
  const valid = !!unit && name.trim().length >= 2 && /^[+\d][\d\s-]{6,15}$/.test(phone.trim()) && (bookingAmount ?? 0) > 0 && !!quote.data && !quote.isError && paid <= total;
  if (!unit || !project) return null;
  return (
    <Drawer open={open} onClose={onClose} width={620} title={`Book ${unitLabel(unit)} · ${project.name}`} subtitle={`${unit.type} · ${sqft(unit.superSqft)} super / ${sqft(unit.carpetSqft)} carpet · base ${money(unit.basePriceMinor)}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!valid} loading={book.isPending} onClick={() => book.mutate()}>Confirm booking</Button></>}>
      <div className="space-y-5">
        <section className="grid grid-cols-2 gap-3">
          <h3 className="col-span-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Buyer</h3>
          <Field label="Name" error={errors['customer.name']}>{(p) => <Input {...p} autoFocus value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="Phone" error={errors['customer.phone'] ?? errors.customer} hint="An existing customer with this phone is reused">{(p) => <Input {...p} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
          {can('real-estate.lead.view') && <>
            <Field label="Salesperson" optional hint="Commission at the employee's rate">{(p) => <Select {...p} value={salesPersonId} onChange={(e) => setSales(e.target.value)}><option value="">—</option>{meta.data?.staff.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}</Select>}</Field>
            <Field label="Channel partner" optional>{(p) => <Select {...p} value={partnerId} onChange={(e) => setPartner(e.target.value)}><option value="">None (direct)</option>{meta.data?.partners.map((s) => <option key={s._id} value={s._id}>{s.name}{s.firm ? ` · ${s.firm}` : ''} ({pct(s.rate)})</option>)}</Select>}</Field>
          </>}
        </section>
        <section className="grid grid-cols-2 gap-3">
          <h3 className="col-span-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Price & payment plan</h3>
          <Field label="Discount" error={errors.discountMinor}>{(p) => <MoneyInput {...p} value={discount} onChange={setDiscount} />}</Field>
          <Field label="Booking amount" hint="Before GST, if the project is taxable" error={errors.bookingAmountMinor}>{(p) => <MoneyInput {...p} value={bookingAmount} onChange={setBookingAmount} />}</Field>
          {quote.isError && <p role="alert" className="col-span-2 text-[12.5px] text-danger">{(quote.error as Error).message}</p>}
          {quote.data && (
            <div className="col-span-2 rounded-[14px] border border-line bg-white/60 p-3 text-[13px]">
              <div className="mb-2 flex justify-between font-medium"><span>Agreement value</span><span className="tabular">{money(quote.data.agreementValueMinor)}</span></div>
              <ul className="divide-y divide-line">
                {quote.data.schedule.map((s) => <li key={s.key} className="flex justify-between py-1"><span>{s.label}{s.shareRate ? <span className="ml-1 text-2xs text-ink-3">{pct(s.shareRate)} of balance</span> : null}</span><span className="tabular">{money(s.amountMinor)}</span></li>)}
              </ul>
              <p className="mt-2 text-2xs text-ink-3">{project.gst.mode === 'taxable' ? `GST at ${pct(project.gst.rate)} (the rate set on this project) is added to each demand note.` : 'This project is set up as GST-exempt; demand notes carry no GST.'} Later milestones are demanded as construction reaches them.</p>
            </div>
          )}
        </section>
        {quote.data && (
          <section className="space-y-3">
            <h3 className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Booking amount demand</h3>
            <QuoteBreakup q={quote.data} label="Demand total" />
            <PaymentsEditor rows={rows} onChange={setRows} dueMinor={total} />
            {paid > total && <p className="text-[12px] text-danger">More than the demand total.</p>}
            <p className="text-2xs text-ink-3">Anything not paid now stays due on the buyer's account and is collected against this demand later.</p>
          </section>
        )}
        <Field label="Notes" optional>{(p) => <Input {...p} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
      </div>
    </Drawer>
  );
}
