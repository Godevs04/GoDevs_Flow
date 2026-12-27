import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { Button, Checkbox, Dialog, ErrorState, Field, Input, ProductPicker, QtyInput, Select, toast, useDebounced, type Pack, type ProductLite } from '../../../ui';
import { PackSelect } from '../packs';
import { NoShiftNotice, useNoShift } from './CashShift';
import { METHOD_LABEL, type Invoice } from './shared';
import { SizePickDialog, SizeQtyDialog, isDesign } from '../stock/sizes';
import { ReasonField, ReturnLines, toReturn, useReturnRules, type Back, type ReturnBill } from './ReturnLines';

interface Preview { creditMinor: number; totalMinor: number; toPayMinor: number; toGiveBackMinor: number }
interface NewLine { key: number; product: ProductLite | null; pack?: Pack | null; qtyMilli: number | null; serials: string }
let n = 0;
const blank = (): NewLine => ({ key: ++n, product: null, qtyMilli: 1000, serials: '' });

/** Goods back and other goods out in one step. The amounts always come from the server. */
export function ExchangeDialog({ inv, atBranchId, onClose }: { inv: ReturnBill; /** The branch that takes the goods, if not the one that sold them. */ atBranchId?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [qtys, setQtys] = useState<Back>({});
  const rules = useReturnRules();
  const [sizeFor, setSizeFor] = useState<number | null>(null);
  const [design, setDesign] = useState<{ key: number; id: string } | null>(null);
  const [lines, setLines] = useState<NewLine[]>([blank()]);
  const [method, setMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [restock, setRestock] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const noShift = useNoShift(atBranchId ?? inv.branchId);
  const returned = toReturn(qtys);
  const goods = lines.filter((l) => l.product && l.qtyMilli).map((l) => ({ productId: l.product!.id, unitId: l.pack?.id, qtyMilli: l.qtyMilli!, ...(l.product!.tracking === 'serial' ? { serialNos: l.serials.split(/[\s,]+/).filter(Boolean).map((x) => x.toUpperCase()) } : {}) }));
  const body = JSON.stringify({ returned, lines: goods, atBranchId });
  const looked = !rules.inspect || returned.every((r) => 'condition' in r);
  const asked = useDebounced(body, 350);
  const preview = useQuery({ queryKey: ['exchange-preview', inv.id, asked], queryFn: () => tenantApi.post<Preview>(`/sales/${inv.id}/exchange/preview`, JSON.parse(asked)), enabled: returned.length > 0 && looked, placeholderData: (p) => p, retry: false, gcTime: 0 });
  const p = preview.data;
  const fresh = Boolean(p) && asked === body && !preview.isFetching && !preview.isError;
  const pay = p?.toPayMinor ?? 0;
  const giveBack = p?.toGiveBackMinor ?? 0;
  const set = (key: number, patch: Partial<NewLine>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const change = <T,>(set: (v: T) => void) => (v: T) => (setErrors({}), set(v));
  const save = useMutation({
    mutationFn: () => postOnce<{ sale: Invoice; creditNote: Invoice }>(`/sales/${inv.id}/exchange`, {
      returned, lines: goods, atBranchId, expectedTotalMinor: p?.totalMinor, reason, restock, payments: pay > 0 ? [{ method: chosen, amountMinor: pay }] : [], refundMethod: giveBack > 0 ? chosen : 'cash',
    }),
    onSuccess: (r) => {
      toast.success(`Exchanged: credit note ${r.creditNote.number}, new bill ${r.sale.number}`);
      ['sales', 'sale', 'products', 'product', 'stock', 'registers', 'register', 'dashboard', 'insights'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
      onClose();
      void navigate(`/app/sales/${r.sale.id}`);
    },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); void preview.refetch(); toast.error(e); },
  });
  const methods = ['cash', 'upi', 'card', 'bank', ...(giveBack > 0 && inv.customerId ? ['store_credit'] : [])].filter((m) => giveBack <= 0 || rules.allows(m));
  const chosen = methods.includes(method) ? method : methods[0] ?? 'cash';
  return (
    <Dialog open onClose={onClose} title={`Exchange from ${inv.number}`} wide
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!fresh || !goods.length || reason.trim().length < 3 || (giveBack > 0 && chosen === 'cash' && noShift)} loading={save.isPending} onClick={() => save.mutate()}>{pay > 0 ? `Collect ${money(pay)} and exchange` : giveBack > 0 && chosen !== 'store_credit' ? `Give back ${money(giveBack)} and exchange` : 'Exchange'}</Button></>}>
      <p className="mb-2 text-[13px] font-semibold">Coming back</p>
      <ReturnLines inv={inv} back={qtys} onChange={change(setQtys)} each={rules.each} inspect={rules.inspect}>
        {(i) => <button type="button" className="block text-[12px] font-medium text-brand hover:underline" onClick={() => setSizeFor(i)}>Choose another size or colour</button>}
      </ReturnLines>
      <p className="mt-4 mb-2 text-[13px] font-semibold">Going out</p>
      <ul className="space-y-2">
        {lines.map((l) => (
          <li key={l.key} className="grid grid-cols-[minmax(0,1fr)_110px_36px] items-start gap-2">
            <div><ProductPicker value={l.product} onChange={(product) => (setErrors({}), isDesign(product) ? setDesign({ key: l.key, id: product!.id }) : set(l.key, { product, pack: null }))} /><PackSelect product={l.product} value={l.pack} use="forSale" className="mt-1" onChange={(pack) => set(l.key, { pack })} /></div>
            <QtyInput aria-label="Quantity going out" unit={l.pack?.name ?? l.product?.unit} value={l.qtyMilli} onChange={(qtyMilli) => set(l.key, { qtyMilli })} />
            <Button variant="ghost" aria-label="Remove item" icon={<Trash2 className="size-4" />} disabled={lines.length === 1} onClick={() => setLines(lines.filter((x) => x.key !== l.key))} />
            {l.product?.tracking === 'serial' && <Input className="col-span-2 font-mono uppercase" aria-label={`Serial numbers for ${l.product.name}`} placeholder="Serial / IMEI, one for each unit" value={l.serials} onChange={(e) => set(l.key, { serials: e.target.value })} />}
          </li>
        ))}
      </ul>
      <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="size-3.5" />} onClick={() => setLines([...lines, blank()])}>Add item</Button>
      {Object.values(errors).map((e, i) => <p key={i} role="alert" className="mt-1 text-[12.5px] text-danger">{e}</p>)}
      {preview.isError ? <ErrorState error={preview.error} onRetry={() => preview.refetch()} /> : returned.length > 0 && p && (
        <dl aria-live="polite" className={`mt-4 grid grid-cols-3 gap-3 rounded-control bg-sunken px-4 py-3 text-[13px] ${fresh ? '' : 'opacity-60'}`}>
          <div><dt className="text-ink-3">Credit for the return</dt><dd className="text-[16px] font-semibold tabular">{money(p.creditMinor)}</dd></div>
          <div><dt className="text-ink-3">New items</dt><dd className="text-[16px] font-semibold tabular">{money(p.totalMinor)}</dd></div>
          <div><dt className="text-ink-3">{pay > 0 ? 'Customer pays' : giveBack > 0 ? 'Customer gets back' : 'Difference'}</dt><dd className="text-[18px] font-semibold text-brand tabular">{money(pay || giveBack)}</dd></div>
        </dl>
      )}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(pay > 0 || giveBack > 0) && <Field label={pay > 0 ? 'Paid by' : 'Give back as'}>{(f) => <Select {...f} value={chosen} onChange={(e) => setMethod(e.target.value)}>{methods.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</Select>}</Field>}
        <ReasonField value={reason} onChange={setReason} reasons={rules.reasons} />
        {giveBack > 0 && chosen === 'cash' && noShift && <div className="sm:col-span-2"><NoShiftNotice>You have no cash shift open at this branch, so cash cannot be given back. Choose another way, or</NoShiftNotice></div>}
        {!rules.each && <Checkbox className="sm:col-span-2" checked={restock} onChange={(e) => setRestock(e.target.checked)} label="Put the returned items back into stock" description="Turn off for damaged goods. They are written off instead." />}
      </div>
      {sizeFor !== null && <SizePickDialog productId={inv.lines[sizeFor]!.productId ?? ''} branchId={atBranchId ?? inv.branchId} onClose={() => setSizeFor(null)} onPick={(product) => {
        const out: NewLine = { ...blank(), product, qtyMilli: qtys[sizeFor]?.qtyMilli ?? 1000 };
        setErrors({});
        setLines([...lines.filter((l) => l.product), out]);
        if (!reason) setReason(rules.reasons[0] ?? '');
        setSizeFor(null);
      }} />}
      {design && <SizeQtyDialog productId={design.id} action="Add to the exchange" onClose={() => setDesign(null)} onDone={(picks) => {
        setLines([...lines.filter((l) => l.key !== design.key && l.product), ...picks.map((p) => ({ ...blank(), product: p.product, qtyMilli: p.qtyMilli }))]);
        setDesign(null);
      }} />}
    </Dialog>
  );
}
