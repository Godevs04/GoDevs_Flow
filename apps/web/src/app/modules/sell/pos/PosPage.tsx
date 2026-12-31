import { customPayload, useCustomFieldDefs } from '../../customize/api';
import { CustomFieldsEditor } from '../../customize/CustomFields';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  Banknote, CheckCircle2, BadgePercent, CreditCard, FileText, Landmark, Minus, PauseCircle, PlayCircle, Plus, Printer, ReceiptText, ScanBarcode, Smartphone, Sparkles, Trash2, UserPlus, UserRound, Wallet, X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { experienceFor } from '@godevsflow/shared/industry';
import { amountInWords, calculateDocument, effectivePrice, lineTax, packPrice } from '@godevsflow/shared/billing';
import { ApiError, newKey, tenantApi } from '../../../../lib/api';
import { cn } from '../../../../lib/cn';
import { money } from '../../../../lib/format';
import { tenantIdentity, useCan, useChargesGst, useTenant } from '../../../../lib/session';
import { Badge, Button, Dialog, Field, Input, Kbd, MoneyInput, PartyPicker, QtyInput, qty, toast, useDebounced, type Pack, type PartyLite, type ProductLite } from '../../../../ui';
import { PackSelect } from '../../packs';
import { SizePickDialog, isDesign } from '../../stock/sizes';
import { OffersToday } from './OffersToday';
import { changeHeld, definitelyNotSaved, dropDraft, emptyBill, loadDraft, loadHeld, onHeldChange, pendingSale, saveDraft, sendSale, type Bill, type Held, type Line, type PendingSale, type SaleResult } from './draft';

const METHODS = [
  { id: 'cash', label: 'Cash', icon: Banknote, key: 'F5' },
  { id: 'upi', label: 'UPI', icon: Smartphone, key: 'F6' },
  { id: 'card', label: 'Card', icon: CreditCard, key: 'F7' },
  { id: 'bank', label: 'Bank', icon: Landmark, key: 'F8' },
] as const;

/** What the server charges for the bill now, with the offers it gives. */
interface Quote { subtotalMinor: number; discountMinor: number; taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number; roundOffMinor: number; totalMinor: number; interState: boolean; offers: { promotionId: string; name: string; times: number; savingMinor: number }[]; lines: { unitPriceMinor: number; offerDiscountMinor: number; totalMinor: number }[] }
const priceOf = (l: Pick<Line, 'product' | 'pack'>, tier?: string) => (l.pack ? packPrice(l.product, l.pack, tier) : effectivePrice(l.product, tier));
/** A customer with agreed prices pays what the server finds for them. A rate is sent only when somebody typed another one. With dealer classes any customer can have agreed prices, so the server is always asked. */
const byList = (bill: Pick<Bill, 'customer'>, l: Line) => Boolean(bill.customer && (bill.customer.priceListId || useTenant.getState().session?.entitlements?.switches.includes('wholesale.advanced'))) && l.unitPriceMinor === priceOf(l, bill.customer?.priceTier);
const saleLines = (bill: Bill) => bill.lines.map((l) => ({ productId: l.product.id, unitId: l.pack?.id, qtyMilli: l.qtyMilli, ...(byList(bill, l) ? {} : { unitPriceMinor: l.unitPriceMinor }), discountRate: l.discountRate || undefined }));

// ---------------------------------------------------------------- page

/** A counter belongs to one person at one branch: a change of either starts with that person's own bill. */
export function PosPage() {
  const branchId = useTenant((s) => s.branchId);
  const scope = `${useTenant(tenantIdentity)}:${branchId}`;
  return <Counter key={scope} scope={scope} />;
}

function Counter({ scope }: { scope: string }) {
  const can = useCan();
  const qc = useQueryClient();
  const session = useTenant((s) => s.session)!;
  const gst = useChargesGst();
  const branchId = useTenant((s) => s.branchId);
  const [bill, setBill] = useState<Bill>(() => loadDraft(scope));
  const [selected, setSelected] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [done, setDone] = useState<SaleResult | null>(null);
  const [held, setHeld] = useState<Held[]>(() => loadHeld(scope));
  const [heldOpen, setHeldOpen] = useState(false);
  const [serialAsk, setSerialAsk] = useState<ProductLite | null>(null);
  const [sizeAsk, setSizeAsk] = useState<string | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const canPrice = can('catalog.price.edit');

  const registers = useQuery({ queryKey: ['registers', branchId], queryFn: () => tenantApi.get<{ mine: { id: string; register: string; openedAt: string } | null }>('/registers'), enabled: can('pos.register.view') });
  const shift = registers.data?.mine ?? null;

  // Refused storage (full or switched off) must not stop billing, but the cashier should know.
  const warned = useRef(false);
  const stored = useCallback((ok: boolean) => {
    if (!ok && !warned.current) toast.error('This browser cannot store the bill. It will be lost if the page is reloaded.');
    warned.current ||= !ok;
  }, []);
  useEffect(() => {
    // A saved bill is finished: keeping it would offer it again after a reload.
    if (!done) stored(saveDraft(scope, bill));
  }, [scope, bill, done, stored]);
  useEffect(() => onHeldChange(scope, () => setHeld(loadHeld(scope))), [scope]);
  const updateHeld = (fn: (h: Held[]) => Held[]) => {
    const r = changeHeld(scope, fn);
    stored(r.stored);
    setHeld(r.held);
  };

  // ---- line operations
  const addProduct = useCallback((p: ProductLite, opts: { qtyMilli?: number; serialNo?: string; pack?: Pack } = {}) => {
    // A design is not sold itself, unless a shop keeps stock on it. In the list of designs the figure counts all its sizes.
    if (isDesign(p) && !opts.pack && (p.variantCount || (p.stockMilli ?? 0) <= 0)) {
      setSizeAsk(p.id);
      return;
    }
    if (p.tracking === 'serial' && !opts.serialNo) {
      setSerialAsk(p);
      return;
    }
    setBill((b) => {
      const existing = b.lines.find((l) => l.product.id === p.id && l.pack?.id === opts.pack?.id && p.tracking !== 'serial' && !p.isWeighed && !opts.qtyMilli);
      if (existing) {
        setSelected(existing.key);
        return { ...b, lines: b.lines.map((l) => (l === existing ? { ...l, qtyMilli: l.qtyMilli + 1000 } : l)) };
      }
      const sameSerialLine = p.tracking === 'serial' ? b.lines.find((l) => l.product.id === p.id) : undefined;
      if (sameSerialLine && opts.serialNo) {
        if (sameSerialLine.serialNos.includes(opts.serialNo)) {
          toast.error(`${opts.serialNo} is already on this bill`);
          return b;
        }
        setSelected(sameSerialLine.key);
        return { ...b, lines: b.lines.map((l) => (l === sameSerialLine ? { ...l, serialNos: [...l.serialNos, opts.serialNo!], qtyMilli: (l.serialNos.length + 1) * 1000 } : l)) };
      }
      const key = newKey();
      setSelected(key);
      return {
        ...b,
        lines: [...b.lines, { key, product: p, pack: opts.pack ?? null, qtyMilli: opts.qtyMilli ?? 1000, unitPriceMinor: priceOf({ product: p, pack: opts.pack }, b.customer?.priceTier), discountRate: 0, serialNos: opts.serialNo ? [opts.serialNo] : [] }],
      };
    });
  }, []);

  const patchLine = (key: string, patch: Partial<Line>) => setBill((b) => ({ ...b, lines: b.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const removeLine = (key: string) => setBill((b) => ({ ...b, lines: b.lines.filter((l) => l.key !== key) }));

  /** Another price tier re-prices the bill. Reopening a bill does not: rates agreed on it must stay. */
  const setCustomer = (customer: PartyLite | null) =>
    setBill((b) => ({
      ...b, customer,
      lines: b.customer?.priceTier === customer?.priceTier ? b.lines : b.lines.map((l) => ({ ...l, unitPriceMinor: priceOf(l, customer?.priceTier) })),
    }));

  // ---- a first estimate at once; the server's price, with its offers, follows and is the one charged
  const local = useMemo(() => {
    if (!bill.lines.length) return null;
    try {
      return calculateDocument(
        bill.lines.map((l) => ({ qtyMilli: l.qtyMilli, unitsMilli: Math.round((l.qtyMilli * (l.pack?.sizeMilli ?? 1000)) / 1000), unitPriceMinor: l.unitPriceMinor, discountRate: l.discountRate, ...(gst ? lineTax(l.product) : { taxRate: 0 }), cessRate: gst ? l.product.cessRate ?? 0 : 0, priceIncludesTax: l.product.priceIncludesTax })),
        { billDiscountMinor: bill.billDiscountMinor },
      );
    } catch {
      return null;
    }
  }, [bill, gst]);
  const priced = bill.lines.length && branchId ? JSON.stringify({ branchId, customerId: bill.customer?.id, lines: saleLines(bill), billDiscountMinor: bill.billDiscountMinor || undefined }) : '';
  const asked = useDebounced(priced, 250);
  const quote = useQuery({ queryKey: ['pos-quote', asked], queryFn: () => tenantApi.post<Quote>('/sales/preview', JSON.parse(asked)), enabled: Boolean(asked) && !done && !bill.pending, retry: false, staleTime: 60_000, gcTime: 60_000 });
  const fresh = Boolean(priced) && asked === priced && quote.isSuccess && !quote.isFetching ? quote.data : null;
  const quoteError = asked === priced && quote.isError && !quote.isFetching ? quote.error : null;
  const calc = fresh ?? local;
  const rateOf = (l: Line, i: number) => (byList(bill, l) ? fresh?.lines[i]?.unitPriceMinor ?? l.unitPriceMinor : l.unitPriceMinor);
  const needsRx = bill.lines.some((l) => ['H', 'H1', 'X'].includes(l.product.drug?.schedule ?? ''));
  const itemCount = bill.lines.reduce((a, l) => a + (l.qtyMilli * (l.pack?.sizeMilli ?? 1000)) / 1000, 0) / 1000;

  const newBill = () => {
    setBill(emptyBill());
    setDone(null);
    setSelected(null);
    requestAnimationFrame(() => scanRef.current?.focus());
  };
  const hold = () => {
    if (!bill.lines.length) return;
    updateHeld((h) => [{ id: newKey(), at: new Date().toISOString(), label: bill.customer?.name ?? `${bill.lines.length} item${bill.lines.length === 1 ? '' : 's'}`, bill }, ...h]);
    toast.success('Bill put on hold');
    newBill();
  };

  // ---- saving
  const [sending, setSending] = useState(false);
  /** `resend` repeats a sale whose outcome is unknown, exactly as it was sent. */
  const save = async (p: PendingSale, resend: boolean): Promise<unknown> => {
    if (sending) return null;
    const frozen: Bill = { ...bill, pending: p };
    // Stored before the request leaves, so even a crash right now cannot lead to a second bill.
    stored(saveDraft(scope, frozen));
    setBill(frozen);
    setSending(true);
    try {
      const r = await sendSale(p);
      dropDraft(scope, bill.id);
      setPayOpen(false);
      setDone({ ...r, changeMinor: p.changeMinor });
      for (const k of ['products', 'sales', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] });
      return null;
    } catch (e) {
      if (definitelyNotSaved(e, resend)) {
        const { pending: _p, ...open } = frozen;
        saveDraft(scope, open);
        setBill(open);
        // A price or an offer changed meanwhile: show the new total before anything is taken.
        void qc.invalidateQueries({ queryKey: ['pos-quote'] });
      } else {
        setPayOpen(false);
      }
      toast.error(e);
      return e;
    } finally {
      setSending(false);
    }
  };
  const unconfirmed = !!bill.pending && !sending && !done;

  // ---- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (payOpen || serialAsk || sizeAsk || (bill.pending && !done)) return;
      if (e.key === 'F2') { e.preventDefault(); scanRef.current?.focus(); }
      if (e.key === 'F9' && bill.lines.length && !quoteError) { e.preventDefault(); setPayOpen(true); }
      if (e.key === 'F4') { e.preventDefault(); if (done) newBill(); else if (bill.lines.length) hold(); }
      if (done && e.key === 'Enter') { e.preventDefault(); newBill(); }
      if (selected && document.activeElement === document.body) {
        const l = bill.lines.find((x) => x.key === selected);
        if (!l) return;
        if (e.key === '+') patchLine(l.key, { qtyMilli: l.qtyMilli + 1000 });
        if (e.key === '-' && l.qtyMilli > 1000) patchLine(l.key, { qtyMilli: l.qtyMilli - 1000 });
        if (e.key === 'Delete') removeLine(l.key);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="flex h-full flex-col">
      {/* top strip */}
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-solid px-5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-control bg-brand-soft text-brand"><ScanBarcode className="size-4" /></span>
          <div>
            <p className="text-[14px] leading-4 font-semibold">Billing counter</p>
            <p className="text-2xs text-ink-3">{session.branches.find((b) => b.id === branchId)?.name ?? '—'}</p>
          </div>
        </div>
        {can('pos.register.view') && (
          shift ? (
            <Badge tone="positive" className="ml-2"><span className="size-1.5 rounded-full bg-positive" />{shift.register} open</Badge>
          ) : (
            <Link to="/app/registers" className="ml-2"><Badge tone="warning">No shift open — cash is not counted and cannot be refunded</Badge></Link>
          )
        )}
        <div className="ml-auto flex items-center gap-2">
          <OffersToday branchId={branchId} />
          <Button size="sm" variant="ghost" icon={<PlayCircle className="size-4" />} onClick={() => setHeldOpen(true)} disabled={!held.length}>Held <span className="tabular">({held.length})</span></Button>
          <Button size="sm" variant="ghost" icon={<PauseCircle className="size-4" />} onClick={hold} disabled={!bill.lines.length}>Hold <Kbd>F4</Kbd></Button>
          <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={newBill} disabled={!bill.lines.length}>Clear</Button>
        </div>
      </div>

      <div className="grid grid-cols-1 flex-1 content-start gap-4 p-4 lg:min-h-0 lg:content-stretch lg:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* left: scanner + cart */}
        <section className="glass flex flex-col rounded-panel lg:min-h-0">
          <Scanner inputRef={scanRef} onAdd={addProduct} />
          <div className="min-h-0 flex-1 overflow-y-auto">
            {!bill.lines.length ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
                <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex size-16 items-center justify-center rounded-panel border border-line bg-sunken text-brand">
                  <ScanBarcode className="size-7" />
                </motion.div>
                <p className="text-[16px] font-semibold">Scan a barcode or type an item name</p>
                <p className="max-w-sm text-[13px] text-ink-3">Weighed-item labels, SKUs and serial / IMEI numbers work too. <Kbd>F2</Kbd> search · <Kbd>F9</Kbd> pay · <Kbd>F4</Kbd> hold</p>
              </div>
            ) : (
              <table className="w-full text-left">
                <thead className="sticky top-0 z-[1] bg-sunken">
                  <tr className="text-[12px] font-medium text-ink-3">
                    <th className="w-8 px-3 py-2">#</th><th className="py-2">Item</th><th className="w-[140px] py-2 text-center">Qty</th><th className="w-[110px] py-2 text-right">Rate</th><th className="w-[68px] py-2 text-right">Disc %</th><th className="w-[104px] py-2 pr-3 text-right">Amount</th><th className="w-9" />
                  </tr>
                </thead>
                <tbody>
                  <AnimatePresence initial={false}>
                    {bill.lines.map((l, i) => (
                      <motion.tr key={l.key} layout initial={{ opacity: 0, backgroundColor: 'rgba(81,70,229,0.12)' }} animate={{ opacity: 1, backgroundColor: 'rgba(81,70,229,0)' }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.35 }}
                        onClick={() => setSelected(l.key)} className={cn('border-b border-line align-middle', selected === l.key && 'bg-brand-soft/50')}>
                        <td className="px-3 py-2.5 text-[12px] text-ink-3 tabular">{i + 1}</td>
                        <td className="py-2.5 pr-2">
                          <p className="text-[14px] font-medium">{l.product.name}</p>
                          <p className="text-2xs text-ink-3">
                            {l.product.sku}{gst ? ` · GST ${(local?.lines[i]?.taxRate ?? l.product.taxRate) / 100}%` : ''}{l.product.drug?.schedule && ['H', 'H1', 'X'].includes(l.product.drug.schedule) ? ' · Rx' : ''}
                            {!!fresh?.lines[i]?.offerDiscountMinor && <span className="ml-1 font-medium text-positive">offer −{money(fresh.lines[i]!.offerDiscountMinor)}</span>}
                            {l.serialNos.length > 0 && <span className="ml-1 font-mono text-violet">{l.serialNos.join(', ')}</span>}
                          </p>
                        </td>
                        <td className="py-2">
                          {l.product.tracking === 'serial' ? (
                            <p className="text-center font-semibold tabular">{l.serialNos.length}</p>
                          ) : (
                            <div className="flex items-center justify-center gap-1">
                              <button aria-label="Less" onClick={() => l.qtyMilli > 1000 && patchLine(l.key, { qtyMilli: l.qtyMilli - 1000 })} className="flex size-7 items-center justify-center rounded-[8px] border border-line-strong bg-solid hover:border-brand/50"><Minus className="size-3.5" /></button>
                              <QtyInput aria-label={`Quantity of ${l.product.name}`} className="w-16" value={l.qtyMilli} onChange={(v) => v && v > 0 && patchLine(l.key, { qtyMilli: v })} />
                              <button aria-label="More" onClick={() => patchLine(l.key, { qtyMilli: l.qtyMilli + 1000 })} className="flex size-7 items-center justify-center rounded-[8px] border border-line-strong bg-solid hover:border-brand/50"><Plus className="size-3.5" /></button>
                            </div>
                          )}
                        </td>
                        <td className="py-2 text-right">
                          <PackSelect product={l.product} value={l.pack} use="forSale" className="mb-1" onChange={(pack) => patchLine(l.key, { pack, unitPriceMinor: priceOf({ product: l.product, pack }, bill.customer?.priceTier) })} />
                          {canPrice ? <MoneyInput aria-label="Rate" className="ml-auto w-[110px]" value={rateOf(l, i)} onChange={(v) => patchLine(l.key, { unitPriceMinor: v ?? 0 })} /> : <span className="tabular">{money(rateOf(l, i))}</span>}
                          {byList(bill, l) && fresh && rateOf(l, i) !== l.unitPriceMinor && <span className="block text-2xs text-positive">agreed price</span>}
                        </td>
                        <td className="py-2 text-right">
                          <input aria-label="Discount percent" inputMode="decimal" value={l.discountRate ? String(l.discountRate / 100) : ''} placeholder="0"
                            onChange={(e) => {
                              const t = e.target.value.replace(/[^\d.]/g, '');
                              if (!/^\d{0,2}(\.\d{0,2})?$/.test(t)) return;
                              patchLine(l.key, { discountRate: t ? Math.round(Number(t) * 100) : 0 });
                            }}
                            className="ml-auto h-9 w-14 rounded-control border border-line-strong bg-solid/90 px-2 text-right tabular focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />
                        </td>
                        <td className="py-2 pr-3 text-right text-[14px] font-semibold tabular">{calc ? money(calc.lines[i]?.totalMinor) : '—'}</td>
                        <td className="pr-2"><button aria-label={`Remove ${l.product.name}`} onClick={() => removeLine(l.key)} className="rounded-[8px] p-1.5 text-ink-3 hover:bg-danger-soft hover:text-danger"><Trash2 className="size-4" /></button></td>
                      </motion.tr>
                    ))}
                  </AnimatePresence>
                </tbody>
              </table>
            )}
          </div>
          <QuickPick onAdd={addProduct} />
        </section>

        {/* right: customer + totals */}
        <aside className="flex min-h-0 flex-col gap-4">
          <section className="glass rounded-panel p-4">
            <CustomerBox customer={bill.customer} onChange={setCustomer} />
          </section>
          <section className="glass relative flex flex-1 flex-col overflow-hidden rounded-panel p-5">
            <div className="relative flex items-center justify-between text-[12px] text-ink-3">
              <span>{bill.lines.length} line{bill.lines.length === 1 ? '' : 's'} · {itemCount.toLocaleString('en-IN')} qty</span>
              <span role="status">{!bill.lines.length ? '' : fresh ? 'Prices and offers checked' : quoteError ? 'Not checked' : 'Checking offers…'}</span>
            </div>
            <dl className="relative mt-4 space-y-2 text-[13.5px]">
              <Row label="Subtotal" value={money(calc?.subtotalMinor ?? 0)} />
              <Row label="Discount" value={`− ${money(calc?.discountMinor ?? 0)}`} muted={!calc?.discountMinor} />
              {gst && <Row label="Taxable value" value={money(calc?.taxableMinor ?? 0)} muted />}
              {!gst ? null : fresh?.interState ? <Row label="IGST" value={money(fresh.igstMinor)} muted /> : <Row label="CGST + SGST" value={money((calc?.cgstMinor ?? 0) + (calc?.sgstMinor ?? 0))} muted />}
              {!!calc?.cessMinor && <Row label="Cess" value={money(calc.cessMinor)} muted />}
              <Row label="Round off" value={money(calc?.roundOffMinor ?? 0)} muted />
            </dl>
            {!!fresh?.offers.length && (
              <ul aria-label="Offers given" className="relative mt-3 space-y-1 rounded-control bg-positive-soft px-3 py-2 text-[13px] text-positive">
                {fresh.offers.map((o) => <li key={o.promotionId} className="flex justify-between gap-3"><span className="flex min-w-0 items-center gap-1.5"><BadgePercent className="size-3.5 shrink-0" /><span className="truncate">{o.name}{o.times > 1 ? ` × ${o.times}` : ''}</span></span><span className="font-medium tabular">−{money(o.savingMinor)}</span></li>)}
              </ul>
            )}
            {quoteError ? <p role="alert" className="relative mt-3 rounded-control bg-danger-soft px-3 py-2 text-[13px] text-danger">{(quoteError as Error).message} <button type="button" className="font-semibold underline" onClick={() => void quote.refetch()}>Check again</button></p> : null}
            <div className="relative mt-3 flex items-center gap-2">
              <span className="text-[12.5px] text-ink-2">Bill discount</span>
              <MoneyInput aria-label="Bill discount" className="ml-auto w-[130px]" value={bill.billDiscountMinor || null} onChange={(v) => setBill((b) => ({ ...b, billDiscountMinor: v ?? 0 }))} />
            </div>
            <div className="relative mt-auto rounded-panel border border-line bg-sunken p-4">
              <p className="text-[12.5px] font-medium text-ink-2">Total payable</p>
              <motion.p key={calc?.totalMinor ?? 0} initial={{ y: 6, opacity: 0.4 }} animate={{ y: 0, opacity: 1 }} className="text-[38px] leading-[46px] font-semibold tracking-[-0.035em] text-ink tabular">{money(calc?.totalMinor ?? 0)}</motion.p>
              {calc && calc.totalMinor > 0 && <p className="mt-0.5 line-clamp-1 text-2xs text-ink-3">{amountInWords(calc.totalMinor)}</p>}
              <button disabled={!bill.lines.length || Boolean(quoteError)} onClick={() => setPayOpen(true)}
                className="mt-4 flex h-13 w-full items-center justify-center gap-2 rounded-control border border-brand-strong/40 bg-brand py-3.5 text-[15.5px] font-semibold text-white transition hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-40">
                <Wallet className="size-5" /> Take payment <span className="rounded-[6px] bg-white/20 px-1.5 font-mono text-2xs">F9</span>
              </button>
            </div>
          </section>
        </aside>
      </div>

      <PaymentDialog open={payOpen} onClose={() => setPayOpen(false)} bill={bill} ready={Boolean(fresh) || sending} problem={quoteError} totalEstimate={calc?.totalMinor ?? 0} needsRx={needsRx} branchId={branchId}
        sending={sending} onSave={(body, change) => save(pendingSale(bill.id, body, calc?.totalMinor ?? 0, change), false)} />
      <Dialog open={unconfirmed || (sending && !payOpen)} onClose={() => undefined} title="Was this bill saved?"
        footer={<>
          <Button disabled={sending} onClick={hold}>Put aside and start a new bill</Button>
          <Button variant="primary" data-autofocus loading={sending} onClick={() => bill.pending && void save(bill.pending, true)}>Check again</Button>
        </>}>
        <p>The server did not answer, so the bill of <strong className="tabular">{money(bill.pending?.totalMinor ?? 0)}</strong> may already be saved.</p>
        <p className="mt-2">Checking again never creates a second bill: you get the saved invoice, or it is saved now. The bill cannot be changed until this is known.</p>
      </Dialog>
      <DoneDialog result={done} onNew={newBill} />
      {sizeAsk && <SizePickDialog productId={sizeAsk} branchId={branchId} onClose={() => setSizeAsk(null)} onPick={(p) => (setSizeAsk(null), addProduct(p), requestAnimationFrame(() => scanRef.current?.focus()))} />}
      <SerialDialog product={serialAsk} onClose={() => setSerialAsk(null)} onAdd={(p, s) => (addProduct(p, { serialNo: s }), setSerialAsk(null))} />
      <Dialog open={heldOpen} onClose={() => setHeldOpen(false)} title="Bills on hold">
        {!held.length ? <p>Nothing on hold.</p> : (
          <ul className="-mx-2 space-y-1">
            {held.map((h) => (
              <li key={h.id} className="flex items-center gap-2 rounded-control px-2 py-2 hover:bg-sunken">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-ink">{h.label}</p>
                  <p className="text-2xs text-ink-3">{new Date(h.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · {h.bill.lines.length} lines{h.bill.pending ? ' · not confirmed' : ''}</p>
                </div>
                <Button size="sm" variant="primary" onClick={() => {
                  setHeldOpen(false);
                  if (!loadHeld(scope).some((y) => y.id === h.id)) {
                    setHeld(loadHeld(scope));
                    return void toast.error('This bill was already resumed in another tab');
                  }
                  if (bill.lines.length) hold();
                  setBill(h.bill);
                  updateHeld((x) => x.filter((y) => y.id !== h.id));
                }}>Resume</Button>
                {!h.bill.pending && <button aria-label="Discard held bill" onClick={() => updateHeld((x) => x.filter((y) => y.id !== h.id))} className="rounded p-1.5 text-ink-3 hover:text-danger"><Trash2 className="size-4" /></button>}
              </li>
            ))}
          </ul>
        )}
      </Dialog>
    </div>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <dt className={muted ? 'text-ink-3' : 'text-ink-2'}>{label}</dt>
      <dd className={cn('tabular', muted ? 'text-ink-2' : 'font-medium text-ink')}>{value}</dd>
    </div>
  );
}

// ---------------------------------------------------------------- scanner / search

function Scanner({ onAdd, inputRef }: { onAdd: (p: ProductLite, o?: { qtyMilli?: number; serialNo?: string; pack?: Pack }) => void; inputRef: React.RefObject<HTMLInputElement | null> }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  /** Results close when the cashier moves on to the bill, so they never cover it. */
  const [open, setOpen] = useState(true);
  const dq = useDebounced(q.trim(), 150);
  const looksLikeCode = /^[\dA-Z-]{6,}$/i.test(dq) && !/\s/.test(dq);
  const results = useQuery({
    queryKey: ['pos-search', dq],
    queryFn: () => tenantApi.get<{ items: ProductLite[] }>('/products', { q: dq, limit: 8, sellable: 'true' }),
    enabled: dq.length >= 2,
    placeholderData: (p) => p,
  });
  const items = dq.length >= 2 ? results.data?.items ?? [] : [];
  useEffect(() => inputRef.current?.focus(), [inputRef]);

  const submit = async () => {
    const code = q.trim();
    if (!code) return;
    // an exact code (barcode / SKU / serial / weighed label) wins over a highlighted search result
    if (looksLikeCode || !items.length) {
      setBusy(true);
      try {
        const r = await tenantApi.get<{ product: ProductLite; qtyMilli?: number; serialNo?: string; unitId?: string }>('/products/lookup', { code });
        const pack = r.unitId ? r.product.packs?.find((x) => x.id === r.unitId) : undefined;
        onAdd(r.product, { qtyMilli: pack ? undefined : r.qtyMilli, serialNo: r.serialNo, pack });
        setQ('');
        return;
      } catch (e) {
        if (!items.length) {
          toast.error(e);
          return;
        }
      } finally {
        setBusy(false);
      }
    }
    const p = items[active];
    if (p) {
      onAdd(p);
      setQ('');
    }
  };

  return (
    <div className="relative border-b border-line p-3" onFocus={() => setOpen(true)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <div className="relative">
        <ScanBarcode className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-brand" />
        <input ref={inputRef} value={q} onChange={(e) => (setQ(e.target.value), setActive(0))} aria-label="Scan or search items" placeholder="Scan barcode, or type item name / SKU…"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === 'Enter') { e.preventDefault(); void submit(); }
            if (e.key === 'Escape') setQ('');
          }}
          className="h-12 w-full rounded-panel border border-brand/25 bg-solid/95 pr-24 pl-12 text-[15px] placeholder:text-ink-3 focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />
        <span className="absolute top-1/2 right-3 -translate-y-1/2">{busy ? <span className="text-[12px] text-ink-3">Looking up…</span> : <Kbd>F2</Kbd>}</span>
      </div>
      <AnimatePresence>
        {open && items.length > 0 && q && (
          <motion.ul onMouseDown={(e) => e.preventDefault()} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="listbox" className="absolute right-3 left-3 z-20 mt-1.5 overflow-hidden rounded-panel border border-line bg-solid p-1 shadow-[var(--shadow-lift)]">
            {items.map((p, i) => (
              <li key={p.id} role="option" aria-selected={i === active}>
                <button onMouseEnter={() => setActive(i)} onClick={() => (onAdd(p), setQ(''), inputRef.current?.focus())} className={cn('flex w-full items-center gap-3 rounded-control px-3 py-2 text-left', i === active && 'bg-brand-soft/70')}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block text-2xs text-ink-3">{p.sku}{p.barcode ? ` · ${p.barcode}` : ''}{p.drug?.genericName ? ` · ${p.drug.genericName}` : ''}{p.packs?.some((x) => x.forSale) ? ` · also by ${p.packs.filter((x) => x.forSale).map((x) => `${x.name} of ${qty(x.sizeMilli)}`).join(', ')}` : ''}</span>
                  </span>
                  {p.kind !== 'service' && p.trackInventory !== false && <span className={cn('text-[12px] tabular', (p.stockMilli ?? 0) <= 0 ? 'text-danger' : 'text-ink-3')}>{((p.stockMilli ?? 0) / 1000).toLocaleString('en-IN')} {p.unit}</span>}
                  <span className="w-20 text-right font-semibold tabular">{money(effectivePrice(p))}</span>
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Touch-friendly quick picks: the first items of each category (for counters without a scanner). */
function QuickPick({ onAdd }: { onAdd: (p: ProductLite) => void }) {
  // Where goods have sizes, one button for each design. The size is asked next.
  const sized = Boolean(experienceFor(useTenant((s) => s.session?.organization.industry))?.newItem.details === 'footwear') || undefined;
  const [open, setOpen] = useState(true);
  const [cat, setCat] = useState('');
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => tenantApi.get<{ items: { id: string; name: string; productCount?: number }[] }>('/categories') });
  const list = useQuery({ queryKey: ['pos-quick', cat], queryFn: () => tenantApi.get<{ items: ProductLite[] }>('/products', { categoryId: cat, limit: 24, sellable: 'true', designs: sized && 'true' }), enabled: open });
  const cs = (cats.data?.items ?? []).filter((c) => (c.productCount ?? 0) > 0);
  return (
    <div className="border-t border-line">
      <div className="flex items-center gap-1.5 overflow-x-auto px-3 py-2">
        <button onClick={() => setOpen((o) => !o)} className="mr-1 flex shrink-0 items-center gap-1 text-[12px] font-semibold whitespace-nowrap text-ink-3 hover:text-ink"><Sparkles className="size-3.5" /> Quick pick</button>
        {open && [{ id: '', name: 'All' }, ...cs].map((c) => (
          <button key={c.id || 'all'} onClick={() => setCat(c.id)} className={cn('h-7 shrink-0 rounded-full px-3 text-[13px] font-medium transition-colors pointer-coarse:h-10', cat === c.id ? 'bg-ink text-white' : 'border border-line bg-solid text-ink-2 hover:bg-sunken')}>{c.name}</button>
        ))}
      </div>
      {open && (
        <div className="grid max-h-[190px] grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2 overflow-y-auto px-3 pb-3">
          {list.isLoading && Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-[62px] rounded-control" />)}
          {list.data?.items.map((p) => (
            <motion.button key={p.id} whileTap={{ scale: 0.96 }} onClick={() => onAdd(p)} className="flex h-[62px] flex-col justify-between rounded-control border border-line bg-solid p-2 text-left transition hover:border-line-strong hover:bg-sunken">
              <span className="line-clamp-2 text-[12.5px] leading-4 font-medium">
                {p.menu?.foodType && <span className={cn('mr-1 inline-block size-2 rounded-[2px] border', p.menu.foodType === 'veg' ? 'border-positive bg-positive' : 'border-danger bg-danger')} />}
                {p.name}
              </span>
              <span className="text-[12px] font-semibold text-brand tabular">{money(effectivePrice(p))}</span>
            </motion.button>
          ))}
          {list.data && !list.data.items.length && <p className="col-span-full py-4 text-center text-[12.5px] text-ink-3">No items in this category yet.</p>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- customer

function CustomerBox({ customer, onChange }: { customer: PartyLite | null; onChange: (c: PartyLite | null) => void }) {
  const can = useCan();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: '', phone: '' });
  const create = useMutation({
    mutationFn: () => tenantApi.post<PartyLite>('/customers', { name: draft.name, phone: draft.phone || undefined }),
    onSuccess: (c) => (onChange(c), setAdding(false), setDraft({ name: '', phone: '' })),
    onError: toast.error,
  });
  if (customer) {
    return (
      <div className="flex items-start gap-3">
        <span className="flex size-10 items-center justify-center rounded-full bg-sunken text-ink-2"><UserRound className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{customer.name}</p>
          <p className="text-[12px] text-ink-3">{[customer.phone, customer.gstin].filter(Boolean).join(' · ') || 'No phone'}</p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {customer.priceTier && customer.priceTier !== 'retail' && <Badge tone="violet">{customer.priceTier} prices</Badge>}
            {!!customer.loyaltyPoints && <Badge tone="accent">{customer.loyaltyPoints} pts</Badge>}
            {!!customer.balanceMinor && <Badge tone="warning">{money(customer.balanceMinor)} due</Badge>}
          </div>
        </div>
        <button aria-label="Remove customer" onClick={() => onChange(null)} className="rounded p-1 text-ink-3 hover:text-ink"><X className="size-4" /></button>
      </div>
    );
  }
  if (adding) {
    return (
      <form className="space-y-2" onSubmit={(e) => (e.preventDefault(), create.mutate())}>
        <p className="text-[13px] font-semibold">New customer</p>
        <Input autoFocus aria-label="Name" placeholder="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <Input aria-label="Phone" placeholder="Mobile number" inputMode="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
        <div className="flex justify-end gap-2"><Button size="sm" onClick={() => setAdding(false)}>Cancel</Button><Button size="sm" variant="primary" type="submit" loading={create.isPending}>Add</Button></div>
      </form>
    );
  }
  return (
    <div>
      <p className="mb-1.5 text-[12px] font-semibold text-ink-3">Customer <span className="font-normal">(walk-in if empty)</span></p>
      <PartyPicker kind="customers" value={null} onChange={onChange}
        footer={can('crm.customer.create') ? (q, close) => (
          <button type="button" onClick={() => (setDraft({ name: /\d/.test(q) ? '' : q, phone: /\d/.test(q) ? q : '' }), setAdding(true), close())} className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-[13px] text-brand hover:bg-brand-soft/60">
            <UserPlus className="size-4" /> Add {q ? `“${q}”` : 'a new customer'}
          </button>
        ) : undefined} />
    </div>
  );
}

// ---------------------------------------------------------------- serial entry

function SerialDialog({ product, onClose, onAdd }: { product: ProductLite | null; onClose: () => void; onAdd: (p: ProductLite, serial: string) => void }) {
  const [s, setS] = useState('');
  const serials = useQuery({ queryKey: ['product', product?.id], queryFn: () => tenantApi.get<{ serials: { serialNo: string }[] }>(`/products/${product!.id}`), enabled: !!product });
  if (!product) return null;
  return (
    <Dialog open onClose={onClose} title={`Serial / IMEI for ${product.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!s.trim()} onClick={() => (onAdd(product, s.trim().toUpperCase()), setS(''))}>Add</Button></>}>
      <form onSubmit={(e) => (e.preventDefault(), s.trim() && (onAdd(product, s.trim().toUpperCase()), setS('')))}>
        <Input data-autofocus className="font-mono uppercase" placeholder="Scan or type the serial number" value={s} onChange={(e) => setS(e.target.value)} />
      </form>
      {!!serials.data?.serials.length && (
        <div className="mt-3">
          <p className="mb-1.5 text-[12px] text-ink-3">In stock</p>
          <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
            {serials.data.serials.map((x) => <button key={x.serialNo} onClick={() => onAdd(product, x.serialNo)} className="rounded-full bg-[#f0ebff] px-2.5 py-1 font-mono text-[12px] text-violet hover:bg-violet hover:text-white">{x.serialNo}</button>)}
          </div>
        </div>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- payment

function PaymentDialog({ open, onClose, bill, ready, problem, totalEstimate, needsRx, branchId, sending, onSave }: {
  open: boolean; onClose: () => void; bill: Bill; /** The total comes from the server, not from the first estimate. */ ready: boolean; problem: Error | null; totalEstimate: number; needsRx: boolean; branchId: string | null; sending: boolean;
  /** Resolves with the failure, or null once saved. */
  onSave: (body: object, changeMinor: number) => Promise<unknown>;
}) {
  const [amounts, setAmounts] = useState<Record<string, number | null>>({});
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [rx, setRx] = useState({ doctorName: '', rxNo: '', patientName: '' });
  const [custom, setCustom] = useState<Record<string, unknown>>({});
  const customDefs = useCustomFieldDefs('sales_invoice');
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) {
      setAmounts({ cash: totalEstimate });
      setRefs({});
      setCustom({});
      setErrors({});
    }
  }, [open, totalEstimate]);
  const paid = Object.values(amounts).reduce<number>((a, v) => a + (v ?? 0), 0);
  const cash = amounts.cash ?? 0;
  const nonCash = paid - cash;
  const remaining = totalEstimate - paid;
  const change = remaining < 0 ? Math.min(-remaining, cash) : 0;
  const onCredit = remaining > 0 ? remaining : 0;
  const creditBlocked = onCredit > 0 && !bill.customer;

  const submit = async () => {
      // cash beyond the bill is change handed back, not revenue: send tendered separately
      const payments = Object.entries(amounts)
        .filter(([, v]) => (v ?? 0) > 0)
        .map(([method, v]) => ({ method, amountMinor: method === 'cash' ? Math.max(0, Math.min(v ?? 0, totalEstimate - nonCash)) : v ?? 0, reference: refs[method] || undefined }))
        .filter((p) => p.amountMinor > 0);
      const e = await onSave({
        branchId,
        customerId: bill.customer?.id,
        lines: saleLines(bill).map((l, i) => ({ ...l, serialNos: bill.lines[i]!.serialNos.length ? bill.lines[i]!.serialNos : undefined })),
        expectedTotalMinor: totalEstimate,
        billDiscountMinor: bill.billDiscountMinor || undefined,
        payments,
        tenderedMinor: cash || undefined,
        prescription: needsRx ? rx : undefined,
        notes: bill.note || undefined,
        custom: customPayload(customDefs.data, custom),
      }, change);
      if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields as Record<string, string>);
  };

  const quick = [totalEstimate, Math.ceil(totalEstimate / 10_000) * 10_000, Math.ceil(totalEstimate / 50_000) * 50_000, Math.ceil(totalEstimate / 200_000) * 200_000].filter((v, i, a) => v > 0 && a.indexOf(v) === i);

  return (
    <Dialog open={open} onClose={() => !sending && onClose()} title="Take payment" wide
      footer={<>
        <Button disabled={sending} onClick={onClose}>Back to bill</Button>
        <Button variant="primary" size="lg" disabled={creditBlocked || !ready} loading={sending || (!ready && !problem)} onClick={() => void submit()} icon={<CheckCircle2 className="size-5" />}>
          {onCredit > 0 ? `Save — ${money(onCredit)} on credit` : 'Complete sale'}
        </Button>
      </>}>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-[minmax(0,1fr)_190px]">
        <form className="space-y-2.5" onSubmit={(e) => (e.preventDefault(), !creditBlocked && !sending && ready && void submit())}>
          {METHODS.map((m) => (
            <div key={m.id} className={cn('flex items-center gap-3 rounded-control border p-2.5 transition', (amounts[m.id] ?? 0) > 0 ? 'border-brand/40 bg-brand-soft/50' : 'border-line bg-solid')}>
              <m.icon className="size-5 text-brand" />
              <span className="w-14 font-medium text-ink">{m.label}</span>
              <MoneyInput aria-label={`${m.label} amount`} className="flex-1" autoFocus={m.id === 'cash'} value={amounts[m.id] ?? null} onChange={(v) => setAmounts((a) => ({ ...a, [m.id]: v }))} />
              {m.id !== 'cash' && (
                <>
                  <Input aria-label={`${m.label} reference`} className="w-24 shrink-0" placeholder="Ref / UTR" value={refs[m.id] ?? ''} onChange={(e) => setRefs((r) => ({ ...r, [m.id]: e.target.value }))} />
                  <button type="button" className="text-[12px] font-medium text-brand hover:underline" onClick={() => setAmounts((a) => ({ ...a, cash: null, [m.id]: totalEstimate }))}>Full</button>
                </>
              )}
            </div>
          ))}
          <div className="flex flex-wrap gap-1.5 pt-1">
            <span className="mr-1 self-center text-[12px] text-ink-3">Cash tendered</span>
            {quick.map((v) => <button type="button" key={v} onClick={() => setAmounts((a) => ({ ...a, cash: v }))} className="h-8 rounded-full border border-line-strong bg-solid px-3 text-[12.5px] font-medium tabular hover:border-brand/50">{money(v)}</button>)}
          </div>
          {needsRx && (
            <div className="mt-3 rounded-control border border-warning/30 bg-warning-soft/60 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-warning"><FileText className="size-4" /> Prescription required (Schedule H / H1 / X)</p>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Doctor" error={errors['prescription.doctorName']}>{(f) => <Input {...f} value={rx.doctorName} onChange={(e) => setRx({ ...rx, doctorName: e.target.value })} />}</Field>
                <Field label="Rx number" error={errors['prescription.rxNo']}>{(f) => <Input {...f} value={rx.rxNo} onChange={(e) => setRx({ ...rx, rxNo: e.target.value })} />}</Field>
                <Field label="Patient" optional>{(f) => <Input {...f} value={rx.patientName} onChange={(e) => setRx({ ...rx, patientName: e.target.value })} />}</Field>
              </div>
            </div>
          )}
          <CustomFieldsEditor entity="sales_invoice" value={custom} onChange={setCustom} errors={errors} className="mt-3 grid" />
          <button type="submit" hidden />
        </form>
        <div className="flex flex-col rounded-panel border border-line bg-sunken p-4">
          <p className="text-[12.5px] font-medium text-ink-2">Bill total</p>
          <p className="text-[26px] font-semibold tabular">{money(totalEstimate)}</p>
          <div className="mt-3 space-y-1.5 text-[13px]">
            <div className="flex justify-between"><span className="text-ink-3">Received</span><span className="tabular">{money(paid)}</span></div>
            {change > 0 && <div className="flex justify-between text-positive"><span>Change to return</span><span className="font-semibold tabular">{money(change)}</span></div>}
            {onCredit > 0 && <div className="flex justify-between text-warning"><span>On customer credit</span><span className="font-semibold tabular">{money(onCredit)}</span></div>}
          </div>
          {creditBlocked && <p className="mt-3 rounded-[8px] border border-warning/25 bg-warning-soft p-2 text-[12px] text-warning">Select a customer to leave a balance on credit, or collect the full amount.</p>}
          {problem && <p role="alert" className="mt-3 text-[12.5px] text-danger">{problem.message}</p>}
          <p className="mt-auto pt-3 text-2xs text-ink-3">If a price or an offer changes before you save, nothing is saved and you see the new total.</p>
        </div>
      </div>
    </Dialog>
  );
}

function DoneDialog({ result, onNew }: { result: SaleResult | null; onNew: () => void }) {
  const can = useCan();
  if (!result) return null;
  return (
    <Dialog open onClose={onNew} title="Sale saved"
      footer={<>
        {can('pos.sale.print') && <Button icon={<Printer className="size-4" />} onClick={() => window.open(`/app/print/sale/${result.id}`, '_blank', 'noopener')}>Print</Button>}
        <Link to={`/app/sales/${result.id}`}><Button icon={<ReceiptText className="size-4" />}>Open invoice</Button></Link>
        <Button variant="primary" onClick={onNew}>New bill <Kbd>Enter</Kbd></Button>
      </>}>
      <div className="flex items-center gap-4">
        <motion.div initial={{ scale: 0.5, rotate: -20, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 18 }}
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-positive text-white">
          <CheckCircle2 className="size-7" />
        </motion.div>
        <div>
          <p className="font-mono text-[13px] text-ink-3">{result.number}</p>
          <p className="text-[24px] font-semibold text-ink tabular">{money(result.totalMinor)}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        <Stat label="Paid" value={money(result.paidMinor)} />
        <Stat label="Change" value={money(result.changeMinor ?? 0)} tone={result.changeMinor ? 'text-positive' : undefined} />
        <Stat label="On credit" value={money(result.balanceMinor)} tone={result.balanceMinor ? 'text-warning' : undefined} />
      </div>
      {!!result.loyaltyEarned && <p className="mt-3 text-[12.5px] text-accent">+{result.loyaltyEarned} loyalty points earned</p>}
    </Dialog>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-control bg-sunken p-2">
      <p className="text-2xs text-ink-3">{label}</p>
      <p className={cn('font-semibold text-ink tabular', tone)}>{value}</p>
    </div>
  );
}
