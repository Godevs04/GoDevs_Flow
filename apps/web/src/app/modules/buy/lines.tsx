import { AnimatePresence, motion } from 'motion/react';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { calculateDocument, followsPrice, lineTax, rateIn, slabsWith } from '@godevsflow/shared/billing';
import { tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { Button, Input, MoneyInput, ProductPicker, QtyInput, RateInput, Select, pct, qty, type Pack, type ProductLite } from '../../../ui';
import { PackSelect } from '../packs';
import { SizeQtyDialog, isDesign } from '../stock/sizes';

export interface PLine {
  key: number;
  product: ProductLite | null;
  /** Bought in this pack: quantity, free quantity and rate are in packs. */
  pack: Pack | null;
  qtyMilli: number | null;
  freeQtyMilli: number | null;
  unitPriceMinor: number | null;
  discountRate: number;
  /** Null while nobody chose one: the rate of the item. */
  taxRate: number | null;
  batchNo: string;
  expiryDate: string;
  mrpMinor: number | null;
  salePriceMinor: number | null;
  serialText: string;
  packedDate: string;
  bestBeforeDate: string;
  /** Came, but was not accepted. It never enters the stock and is not paid. */
  rejectedQtyMilli: number | null;
  rejectReason: string;
  refusing?: boolean;
  /** For receipts against an order: how much is still pending. */
  pendingMilli?: number;
}

export const newPLine = (): PLine => ({ key: Math.random(), product: null, pack: null, qtyMilli: null, freeQtyMilli: null, unitPriceMinor: null, discountRate: 0, taxRate: null, batchNo: '', expiryDate: '', mrpMinor: null, salePriceMinor: null, serialText: '', packedDate: '', bestBeforeDate: '', rejectedQtyMilli: null, rejectReason: '' });

export const serialsOf = (l: PLine) => l.serialText.split(/[\s,]+/).map((s) => s.trim().toUpperCase()).filter(Boolean);
/** Units of the item on a line, whatever pack it is bought in. */
export const unitsOf = (l: PLine) => (((l.qtyMilli ?? 0) + (l.freeQtyMilli ?? 0)) * (l.pack?.sizeMilli ?? 1000)) / 1000;
/** A supplier without a GSTIN charges no GST, and none can be claimed. Before one is chosen, the item's rate shows. */
export const chargesNoGst = (s: { gstin?: string | null } | null) => Boolean(s && !s.gstin?.trim());
const calcLine = (l: PLine, noGst: boolean) => ({
  qtyMilli: l.qtyMilli ?? 1000, unitsMilli: Math.round(((l.qtyMilli ?? 1000) * (l.pack?.sizeMilli ?? 1000)) / 1000), unitPriceMinor: l.unitPriceMinor ?? 0, discountRate: l.discountRate, priceIncludesTax: false,
  ...(noGst ? { taxRate: 0 } : l.taxRate != null ? { taxRate: l.taxRate } : lineTax(l.product)),
});
/** What a line sends to the server. A rate goes along only when it was chosen; otherwise the server takes the item's. */
export const lineBody = (l: PLine, noGst: boolean) => ({ productId: l.product!.id, unitId: l.pack?.id, qtyMilli: l.qtyMilli!, unitPriceMinor: l.unitPriceMinor!, discountRate: l.discountRate || undefined, taxRate: noGst ? undefined : l.taxRate ?? undefined });
/** Dates and refused goods of a line, for a receipt. */
export const arrivalOf = (l: PLine) => ({
  ...(l.product!.tracking === 'batch' ? { packedDate: l.packedDate || undefined, bestBeforeDate: l.bestBeforeDate || undefined } : {}),
  ...(l.rejectedQtyMilli ? { rejectedQtyMilli: Math.round((l.rejectedQtyMilli * (l.pack?.sizeMilli ?? 1000)) / 1000), rejectReason: l.rejectReason || undefined } : {}),
});
/** The expiry date that follows from the packing date, when the item says how long it keeps. */
function expiryFrom(packed: string, days?: number) {
  if (!packed || !days) return '';
  const d = new Date(`${packed}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const isReady = (l: PLine) => Boolean(l.product && l.qtyMilli && l.unitPriceMinor != null);

/** What the reorder page hands over: the items to buy and how many. */
export type BuyList = { productId: string; qtyMilli: number; unitPriceMinor: number | null }[];

/** Fills an empty order or receipt with the items chosen on the reorder page. */
export function useBuyList(setLines: (l: PLine[]) => void) {
  const buy = (useLocation().state as { buy?: BuyList } | null)?.buy;
  const done = useRef(false);
  useEffect(() => {
    if (!buy?.length || done.current) return;
    done.current = true;
    void Promise.all(buy.map((b) => tenantApi.get<{ product: ProductLite }>(`/products/${b.productId}`).then((r) => r.product).catch(() => null))).then((products) => {
      const lines = buy.flatMap((b, i) => { const p = products[i]; return p ? [{ ...newPLine(), product: p, qtyMilli: b.qtyMilli, unitPriceMinor: b.unitPriceMinor ?? p.purchasePriceMinor ?? null, mrpMinor: p.mrpMinor ?? null, salePriceMinor: p.salePriceMinor }] : []; });
      if (lines.length) setLines(lines);
    });
  }, [buy, setLines]);
}

/**
 * Editable purchase line grid. Purchase prices are entered before GST (as on a supplier bill).
 * Totals are an estimate using the shared calculator; the server recalculates on save.
 */
export function PurchaseLines({ lines, onChange, mode, errors = {}, warehouseLabel, noGst = false }: { noGst?: boolean; lines: PLine[]; onChange: (l: PLine[]) => void; mode: 'order' | 'receipt'; errors?: Record<string, string>; warehouseLabel?: string }) {
  const qtyRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const upd = (key: number, patch: Partial<PLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const add = () => onChange([...lines, newPLine()]);
  const [sizing, setSizing] = useState<{ key: number; id: string } | null>(null);
  const receipt = mode === 'receipt';
  const cols = receipt ? 'grid-cols-[minmax(220px,2.2fr)_110px_90px_120px_80px_96px_110px_32px]' : 'grid-cols-[minmax(220px,2.4fr)_120px_130px_90px_96px_120px_32px]';

  return (
    <div>
      <div className="overflow-x-auto">
        <div className="min-w-[860px]">
          <div className={`grid ${cols} gap-2 border-b border-line px-1 pb-1.5 text-2xs font-semibold tracking-[0.02em] text-ink-3 uppercase`}>
            <span>Item</span><span className="text-right">Qty</span>{receipt && <span className="text-right">Free</span>}<span className="text-right">Rate (pre-GST)</span><span className="text-right">Disc %</span><span>GST</span><span className="text-right">Amount</span><span />
          </div>
          <AnimatePresence initial={false}>
            {lines.map((l, i) => {
              const priced = calculateDocument([calcLine(l, noGst)], { roundToRupee: false }).lines[0]!;
              const est = isReady(l) ? priced.totalMinor : null;
              const byPrice = !noGst && followsPrice(l.product);
              const serials = serialsOf(l);
              const needSerial = receipt && l.product?.tracking === 'serial';
              const needBatch = receipt && l.product?.tracking === 'batch';
              const units = Math.round(unitsOf(l) / 1000);
              const err = (f: string) => errors[`lines.${i}.${f}`];
              return (
                <motion.div key={l.key} layout="position" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 16 }} className="border-b border-line/70 py-2">
                  <div className={`grid ${cols} items-start gap-2 px-1`}>
                    <div>
                      <ProductPicker value={l.product} invalid={Boolean(err('productId'))} kinds="standard,finished_good,ingredient,raw_material,semi_finished,medicine"
                        onChange={(p) => {
                          if (isDesign(p)) return setSizing({ key: l.key, id: p!.id });
                          upd(l.key, { product: p, pack: null, unitPriceMinor: p ? (p.purchasePriceMinor ?? l.unitPriceMinor) : null, taxRate: null, mrpMinor: p?.mrpMinor ?? null, salePriceMinor: p?.salePriceMinor ?? null });
                          if (p) requestAnimationFrame(() => qtyRefs.current[l.key]?.focus());
                        }} />
                      <PackSelect product={l.product} value={l.pack} use="forPurchase" className="mt-1" onChange={(pack) => {
                        upd(l.key, { pack, unitPriceMinor: l.unitPriceMinor == null ? null : rateIn(l.unitPriceMinor, l.pack, pack) });
                      }} />
                      {l.pack && !!l.qtyMilli && <p className="mt-0.5 text-2xs text-ink-3">{qty(unitsOf(l), l.product?.unit)} into stock</p>}
                      {l.pendingMilli !== undefined && <p className="mt-0.5 text-2xs text-ink-3">Pending on order: {qty(l.pendingMilli, l.product?.unit)}</p>}
                    </div>
                    <QtyInput ref={(el) => { qtyRefs.current[l.key] = el; }} aria-label="Quantity" unit={l.pack?.name ?? l.product?.unit} value={l.qtyMilli} invalid={Boolean(err('qtyMilli'))} onChange={(v) => upd(l.key, { qtyMilli: v })} />
                    {receipt && <QtyInput aria-label="Free quantity" value={l.freeQtyMilli} onChange={(v) => upd(l.key, { freeQtyMilli: v })} />}
                    <MoneyInput aria-label="Rate before GST" value={l.unitPriceMinor} invalid={Boolean(err('unitPriceMinor'))} onChange={(v) => upd(l.key, { unitPriceMinor: v })}
                      onKeyDown={(e) => { if (e.key === 'Enter' && i === lines.length - 1 && isReady(l)) { e.preventDefault(); add(); } }} />
                    <RateInput aria-label="Discount percent" value={l.discountRate} onChange={(v) => upd(l.key, { discountRate: v })} />
                    <Select aria-label="GST rate" disabled={noGst} value={byPrice && l.taxRate == null ? '' : priced.taxRate} onChange={(e) => upd(l.key, { taxRate: e.target.value === '' ? null : Number(e.target.value) })}>
                      {byPrice && <option value="">{pct(l.taxRate == null ? priced.taxRate : calculateDocument([calcLine({ ...l, taxRate: null }, noGst)]).lines[0]!.taxRate)} auto</option>}
                      {slabsWith(noGst ? 0 : l.taxRate ?? (byPrice ? null : l.product?.taxRate)).map((r) => <option key={r} value={r}>{pct(r)}</option>)}
                    </Select>
                    <span className="pt-2 text-right font-medium tabular">{est === null ? <span className="text-ink-3">—</span> : money(est)}</span>
                    <Button size="sm" variant="ghost" className="mt-1" aria-label="Remove line" icon={<Trash2 className="size-3.5" />} onClick={() => onChange(lines.length > 1 ? lines.filter((x) => x.key !== l.key) : [newPLine()])} />
                  </div>
                  {needBatch && (
                    <div className="mt-2 grid grid-cols-4 gap-2 pl-1 sm:max-w-[720px]">
                      <Input aria-label="Batch number" placeholder="Batch no." className="font-mono" invalid={Boolean(err('batchNo'))} value={l.batchNo} onChange={(e) => upd(l.key, { batchNo: e.target.value })} />
                      <label className="relative"><span className="pointer-events-none absolute -top-1 left-2 bg-solid px-1 text-2xs leading-none text-ink-3">Expiry</span><Input aria-label="Expiry date" type="date" invalid={Boolean(err('expiryDate'))} value={l.expiryDate} onChange={(e) => upd(l.key, { expiryDate: e.target.value })} /></label>
                      <MoneyInput aria-label="MRP" placeholder={`MRP per ${l.product?.unit ?? 'unit'}`} value={l.mrpMinor} onChange={(v) => upd(l.key, { mrpMinor: v })} />
                      <MoneyInput aria-label="Selling price" placeholder={`Price per ${l.product?.unit ?? 'unit'}`} value={l.salePriceMinor} onChange={(v) => upd(l.key, { salePriceMinor: v })} />
                    </div>
                  )}
                  {needBatch && (
                    <div className="mt-2 grid grid-cols-4 gap-2 pl-1 sm:max-w-[720px]">
                      <DateBox label="Packed" value={l.packedDate} onChange={(packedDate) => upd(l.key, { packedDate, expiryDate: l.expiryDate || expiryFrom(packedDate, l.product?.details?.food?.shelfLifeDays) })} />
                      <DateBox label="Best before" value={l.bestBeforeDate} onChange={(bestBeforeDate) => upd(l.key, { bestBeforeDate })} />
                    </div>
                  )}
                  {receipt && l.product && (l.refusing || l.rejectedQtyMilli ? (
                    <div className="mt-2 flex max-w-[720px] items-center gap-2 pl-1">
                      <QtyInput className="w-32" aria-label="Quantity not accepted" unit={l.pack?.name ?? l.product.unit} value={l.rejectedQtyMilli} onChange={(v) => upd(l.key, { rejectedQtyMilli: v })} />
                      <Input aria-label="Why it was not accepted" placeholder="Why: damaged, wrong size, short date" value={l.rejectReason} onChange={(e) => upd(l.key, { rejectReason: e.target.value })} />
                    </div>
                  ) : <button type="button" className="mt-1 pl-1 text-[12px] text-ink-3 hover:text-brand" onClick={() => upd(l.key, { refusing: true })}>Some not accepted?</button>)}
                  {needSerial && (
                    <div className="mt-2 pl-1">
                      <textarea aria-label="Serial numbers" rows={2} value={l.serialText} onChange={(e) => upd(l.key, { serialText: e.target.value })}
                        placeholder="Scan serials / IMEIs — one per line or separated by commas"
                        className={`w-full rounded-control border bg-solid/90 px-3 py-2 font-mono text-[12.5px] uppercase focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none ${err('serialNos') ? 'border-danger' : 'border-line-strong'}`} />
                      <p className={`text-[12px] ${serials.length === units ? 'text-positive' : 'text-warning'}`}>{serials.length} of {units} serial{units === 1 ? '' : 's'} entered{new Set(serials).size !== serials.length ? ' — duplicates found' : ''}</p>
                    </div>
                  )}
                  {Object.entries(errors).filter(([k]) => k.startsWith(`lines.${i}.`)).map(([k, v]) => <p key={k} className="pl-1 text-[12px] text-danger">{v}</p>)}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>
      {noGst && <p className="mt-2 rounded-control bg-warning-soft px-3 py-2 text-[12.5px] text-ink-2">This supplier has no GSTIN on record, so there is no GST to claim: enter what you pay as the rate. If their bill shows GST, add their GSTIN on the supplier's page first.</p>}
      <div className="mt-2 flex items-center gap-3">
        <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={add}>Add line</Button>
        <span className="text-[12px] text-ink-3">Enter in the rate box adds the next line.{warehouseLabel ? ` Stock goes into ${warehouseLabel}.` : ''}</span>
      </div>
      {sizing && <SizeQtyDialog productId={sizing.id} action={receipt ? 'Add to the receipt' : 'Add to the order'} onClose={() => setSizing(null)} onDone={(picks) => {
        const from = lines.find((l) => l.key === sizing.key);
        onChange([...lines.filter((l) => l.key !== sizing.key && l.product), ...picks.map(({ product: p, qtyMilli }) => ({ ...newPLine(), product: p, qtyMilli, unitPriceMinor: p.purchasePriceMinor ?? from?.unitPriceMinor ?? null, mrpMinor: p.mrpMinor ?? null, salePriceMinor: p.salePriceMinor }))]);
        setSizing(null);
      }} />}
    </div>
  );
}

function DateBox({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="relative"><span className="pointer-events-none absolute -top-1 left-2 bg-solid px-1 text-2xs leading-none text-ink-3">{label}</span><Input aria-label={label} type="date" value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}

/** Estimated totals; IGST vs CGST/SGST is decided by the server from both parties' states. */
export function EstimateBox({ lines, noGst = false, inCost = false, extra }: { lines: PLine[]; noGst?: boolean; /** No credit: the GST on the bill is part of the cost, for this reason. */ inCost?: string | false; extra?: React.ReactNode }) {
  const calc = useMemo(() => {
    const ready = lines.filter(isReady);
    if (!ready.length) return null;
    return calculateDocument(ready.map((l) => calcLine(l, noGst)));
  }, [lines, noGst]);
  return (
    <div className="rounded-panel border border-line bg-brand-soft/70 p-4">
      <p className="text-2xs font-semibold tracking-[0.04em] text-ink-3 uppercase">Estimate</p>
      <dl className="mt-2 space-y-1 text-[13px]">
        <div className="flex justify-between"><dt className="text-ink-2">Before tax</dt><dd className="tabular">{money(calc?.taxableMinor ?? 0)}</dd></div>
        {!!calc?.discountMinor && <div className="flex justify-between"><dt className="text-ink-2">Discount</dt><dd className="tabular text-positive">− {money(calc.discountMinor)}</dd></div>}
        <div className="flex justify-between"><dt className="text-ink-2">{inCost && calc?.taxMinor ? 'GST, part of the cost' : 'GST'}</dt><dd className="tabular">{money(calc?.taxMinor ?? 0)}</dd></div>
        {!!calc?.roundOffMinor && <div className="flex justify-between"><dt className="text-ink-2">Round off</dt><dd className="tabular">{money(calc.roundOffMinor)}</dd></div>}
      </dl>
      <div className="mt-2 flex items-baseline justify-between border-t border-line pt-2">
        <span className="text-[13px] font-medium">Total</span>
        <span className="text-[22px] font-semibold tracking-[-0.02em] tabular">{money(calc?.totalMinor ?? 0)}</span>
      </div>
      <p className="mt-1 text-2xs text-ink-3">Final figures, including the IGST / CGST + SGST split, are calculated by the server when you save.</p>
      {inCost && !!calc?.taxMinor && <p className="mt-1 text-2xs text-ink-3">{inCost}, so this GST cannot be claimed. It is added to what the goods cost you.</p>}
      {extra}
    </div>
  );
}
