import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { BadgeCheck, ScanLine, ShieldAlert, ShieldCheck, Wrench } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, EmptyState, ErrorState, Input, Meta, PageHeader, Panel, Skeleton } from '../../../ui';
import { statusLabel } from './common';

interface WarrantyResult {
  serial: { serialNo: string; status: string; purchase?: { number?: string; date?: string; supplierName?: string }; sale?: { invoiceId?: string; number?: string; date?: string; customerName?: string; customerPhone?: string }; warrantyUntil?: string };
  product: { _id: string; name: string; sku: string; brand?: string; warrantyMonths?: number } | null;
  invoice: { _id: string; number: string; date: string; customer?: { name?: string; phone?: string }; totalMinor: number } | null;
  jobs: { _id: string; number: string; createdAt: string; complaint?: string; status: string; warranty?: boolean; invoiceNumber?: string }[];
  warranty: { until?: string; active: boolean; daysLeft: number | null };
}

const SERIAL_STATUS: Record<string, string> = { in_stock: 'In our stock', sold: 'Sold', returned_to_supplier: 'Returned to supplier' };

export function WarrantyPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [serial, setSerial] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const res = useQuery({
    queryKey: ['warranty', serial],
    queryFn: () => tenantApi.get<WarrantyResult>(`/warranty/${encodeURIComponent(serial)}`),
    enabled: Boolean(serial),
  });
  const notFound = res.error instanceof ApiError && res.error.status === 404;
  const d = res.data;

  return (
    <>
      <PageHeader title="Warranty lookup" description="Scan or type a serial / IMEI to see who bought it, when, and whether it is still covered." />
      <Panel className="mb-4 overflow-hidden">
        <form className="flex flex-wrap items-center gap-3" onSubmit={(e) => (e.preventDefault(), setSerial(text.trim().toUpperCase()))}>
          <span className="brand-gradient flex size-11 items-center justify-center rounded-[13px] text-white shadow-[0_8px_20px_-8px_rgb(81_70_229/0.8)]"><ScanLine className="size-5" /></span>
          <Input ref={inputRef} autoFocus aria-label="Serial or IMEI" value={text} onChange={(e) => setText(e.target.value)} placeholder="Serial number or IMEI" className="h-11 max-w-md flex-1 font-mono text-[15px] tracking-wide uppercase" />
          <Button type="submit" size="lg" variant="primary" disabled={!text.trim()} loading={res.isFetching}>Look up</Button>
        </form>
      </Panel>

      {!serial ? (
        <Panel><EmptyState icon={<BadgeCheck className="size-6" />} title="Ready for a serial number" body="Serials are recorded when goods are received and linked to the customer when sold, so lookups work without paper bills." /></Panel>
      ) : res.isLoading ? (
        <Panel><Skeleton className="h-6 w-60" /><Skeleton className="mt-3 h-4 w-96" /><Skeleton className="mt-2 h-4 w-80" /></Panel>
      ) : notFound ? (
        <Panel><EmptyState icon={<ShieldAlert className="size-6" />} title={`No record of ${serial}`} body="Check the number on the device. Items bought elsewhere or before you started using GoDevsFlow will not be found." /></Panel>
      ) : res.isError ? (
        <ErrorState error={res.error} onRetry={() => res.refetch()} />
      ) : d && (
        <AnimatePresence mode="wait">
          <motion.div key={serial} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            <div className={`relative overflow-hidden rounded-panel p-5 text-white shadow-[var(--shadow-lift)] ${d.warranty.active ? 'money-gradient' : 'bg-gradient-to-br from-[#4b5068] to-[#2a2e45]'}`}>
              <div className="pointer-events-none absolute -top-10 -right-10 size-40 rounded-full bg-white/10 blur-2xl" aria-hidden />
              <div className="flex items-center gap-2 text-[13px] font-medium text-white/80">
                {d.warranty.active ? <ShieldCheck className="size-4" /> : <ShieldAlert className="size-4" />}
                {d.warranty.active ? 'Under warranty' : d.warranty.until ? 'Warranty expired' : 'No warranty recorded'}
              </div>
              <p className="mt-2 text-[22px] leading-7 font-semibold">{d.product?.name ?? 'Unknown item'}</p>
              <p className="font-mono text-[13px] text-white/75">{d.serial.serialNo}{d.product?.sku ? ` · ${d.product.sku}` : ''}</p>
              <div className="mt-5 flex flex-wrap gap-6">
                <div><p className="text-2xs tracking-wider text-white/60 uppercase">Covered until</p><p className="text-[17px] font-semibold">{d.warranty.until ? date(d.warranty.until) : '—'}</p></div>
                {d.warranty.daysLeft !== null && <div><p className="text-2xs tracking-wider text-white/60 uppercase">{d.warranty.daysLeft >= 0 ? 'Days left' : 'Expired'}</p><p className="text-[17px] font-semibold tabular">{Math.abs(d.warranty.daysLeft)}{d.warranty.daysLeft < 0 ? ' days ago' : ''}</p></div>}
                <div><p className="text-2xs tracking-wider text-white/60 uppercase">Status</p><p className="text-[17px] font-semibold">{SERIAL_STATUS[d.serial.status] ?? d.serial.status}</p></div>
              </div>
              {can('services.job.create') && d.serial.status === 'sold' && (
                <Button className="mt-5 border-white/30 bg-white/15 text-white hover:bg-white/25" icon={<Wrench className="size-4" />} onClick={() => navigate(`/app/jobs?new=1&serial=${encodeURIComponent(d.serial.serialNo)}`)}>Open a job card</Button>
              )}
            </div>
            <Panel title="Sale & purchase">
              <Meta items={[
                ['Sold on', d.invoice ? date(d.invoice.date) : d.serial.sale?.date ? date(d.serial.sale.date) : '—'],
                ['Invoice', d.invoice ? (can('pos.sale.view') ? <Link key="i" to={`/app/sales/${d.invoice._id}`} className="font-mono text-brand hover:underline">{d.invoice.number}</Link> : d.invoice.number) : d.serial.sale?.number ?? '—'],
                ['Customer', d.invoice?.customer?.name ?? d.serial.sale?.customerName ?? '—'],
                ['Phone', d.invoice?.customer?.phone ?? d.serial.sale?.customerPhone ?? '—'],
                ['Bill amount', d.invoice ? money(d.invoice.totalMinor) : '—'],
                ['Bought from', d.serial.purchase?.supplierName ?? '—'],
                ['Received', d.serial.purchase?.date ? `${date(d.serial.purchase.date)} · ${d.serial.purchase.number ?? ''}` : '—'],
                ['Warranty term', d.product?.warrantyMonths ? `${d.product.warrantyMonths} months` : '—'],
              ]} />
            </Panel>
            <Panel title={`Service history (${d.jobs.length})`} className="lg:col-span-2" flush>
              {!d.jobs.length ? <p className="px-4 py-6 text-center text-[13px] text-ink-3">No repairs recorded for this unit.</p> : (
                <ul className="divide-y divide-line">
                  {d.jobs.map((j) => (
                    <li key={j._id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13px]">
                      <span className="font-mono font-medium">{j.number}</span>
                      <span className="text-ink-3">{date(j.createdAt)}</span>
                      <span className="min-w-0 flex-1 truncate">{j.complaint ?? '—'}</span>
                      {j.warranty && <Badge tone="accent">Warranty claim</Badge>}
                      <Badge tone={j.status === 'delivered' ? 'positive' : j.status === 'cancelled' ? 'neutral' : 'warning'}>{statusLabel(j.status)}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </motion.div>
        </AnimatePresence>
      )}
    </>
  );
}
