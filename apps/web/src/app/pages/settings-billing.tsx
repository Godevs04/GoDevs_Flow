import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ordersInPlan } from '@godevsflow/shared/billing';
import { ApiError, refresh, tenantApi } from '../../lib/api';
import { useCan, useTenant } from '../../lib/session';
import { Button, Checkbox, ErrorState, Field, Input, MoneyInput, Panel, RateInput, Select, Skeleton, toast } from '../../ui';

interface BusinessSettings {
  negativeStock: 'block' | 'allow'; roundToRupee: boolean; cashierDiscountLimitRate: number; ewayBillThresholdMinor?: number; loyaltyPointsPer100: number; loyaltyPointValueMinor: number;
  fyStartMonth: number; upiId?: string; invoiceTerms?: string; requirePurchaseOrder?: boolean;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MAX_LOGO_BYTES = 200 * 1024;

/** Logo printed on invoices. Raster only; stored as a small data URL on the organisation. */
export function LogoPanel() {
  const can = useCan();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const org = useQuery({ queryKey: ['organization'], queryFn: () => tenantApi.get<{ logoUrl?: string; name: string }>('/organization') });
  const save = useMutation({
    mutationFn: (logoUrl: string | null) => tenantApi.put<{ logoUrl: string | null }>('/settings/logo', { logoUrl }),
    onSuccess: (r) => {
      toast.success(r.logoUrl ? 'Logo updated — it prints on new and reprinted invoices' : 'Logo removed');
      void qc.invalidateQueries({ queryKey: ['organization'] });
      void qc.invalidateQueries({ queryKey: ['print-sale'] });
    },
    onError: toast.error,
  });
  const onFile = (f?: File) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast.error('Use a PNG, JPEG or WebP image');
    if (f.size > MAX_LOGO_BYTES) return toast.error(`That image is ${Math.round(f.size / 1024)} KB — keep it under 200 KB`);
    const r = new FileReader();
    r.onload = () => save.mutate(String(r.result));
    r.readAsDataURL(f);
  };
  const logo = org.data?.logoUrl;
  return (
    <Panel title="Invoice logo">
      {org.isLoading ? <Skeleton className="h-24 w-full" /> : (
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-24 w-full items-center justify-center rounded-control border border-dashed border-line-strong bg-white">
            {logo ? <img src={logo} alt={`${org.data?.name ?? ''} logo`} className="max-h-20 max-w-[90%] object-contain" /> : <p className="px-4 text-center text-[12px] text-ink-3">No logo. Invoices print the business name only.</p>}
          </div>
          {can('core.organization.configure') && (
            <div className="flex gap-2">
              <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
              <Button size="sm" icon={<ImagePlus className="size-3.5" />} loading={save.isPending} onClick={() => input.current?.click()}>{logo ? 'Replace' : 'Upload'}</Button>
              {logo && <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => save.mutate(null)}>Remove</Button>}
            </div>
          )}
          <p className="text-center text-2xs text-ink-3">PNG, JPEG or WebP under 200 KB. A wide logo on a white background prints best on thermal paper.</p>
        </div>
      )}
    </Panel>
  );
}

/** Billing behaviour: payments, numbering year, stock policy, discounts and loyalty. */
export function BillingSettingsPanel() {
  const can = useCan();
  const qc = useQueryClient();
  const editable = can('core.organization.configure');
  const hasOrders = useTenant((s) => ordersInPlan(s.session?.heldBack));
  const ordersOnly = useTenant((s) => Boolean(s.session?.requirePurchaseOrder));
  const q = useQuery({ queryKey: ['business-settings'], queryFn: () => tenantApi.get<BusinessSettings>('/settings/business') });
  const [d, setD] = useState<BusinessSettings | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => { if (q.data) setD({ ...q.data, upiId: q.data.upiId ?? '', invoiceTerms: q.data.invoiceTerms ?? '' }); }, [q.data]);
  const save = useMutation({
    // Number rules and the rules of the trade are saved by their own panels; never send a stale copy here.
    mutationFn: () => { const { numberRules: _rules, tradeConfig: _trade, ...rest } = (d ?? {}) as BusinessSettings & { numberRules?: unknown; tradeConfig?: unknown }; return tenantApi.patch<BusinessSettings>('/settings/business', rest); },
    // Signing the session again brings the receiving rule to the other screens.
    onSuccess: (s) => { if (Boolean(s.requirePurchaseOrder) !== ordersOnly) void refresh('tenant'); qc.setQueryData(['business-settings'], s); setErrors({}); toast.success('Billing settings saved'); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  if (q.isError) return <Panel title="Billing & invoices" className="mt-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const dirty = !!d && !!q.data && JSON.stringify({ ...q.data, upiId: q.data.upiId ?? '', invoiceTerms: q.data.invoiceTerms ?? '' }) !== JSON.stringify(d);
  const set = (p: Partial<BusinessSettings>) => setD((x) => (x ? { ...x, ...p } : x));
  return (
    <Panel title="Billing & invoices" className="mt-4" actions={editable && <Button size="sm" variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save billing settings</Button>}>
      {!d ? <Skeleton className="h-40 w-full" /> : (
        <fieldset disabled={!editable} className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-3">
          <Field label="UPI ID for payment QR" optional error={errors.upiId} hint="Printed as a scan-to-pay QR on invoices">{(f) => <Input {...f} value={d.upiId ?? ''} onChange={(e) => set({ upiId: e.target.value.trim() })} placeholder="shopname@okbank" />}</Field>
          <Field label="Financial year starts in" hint="Numbers with {FY} restart each year, e.g. INV/MAIN/26-27/00001">{(f) => <Select {...f} value={d.fyStartMonth} onChange={(e) => set({ fyStartMonth: Number(e.target.value) })}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select>}</Field>
          <Field label="Selling without stock">{(f) => <Select {...f} value={d.negativeStock} onChange={(e) => set({ negativeStock: e.target.value as BusinessSettings['negativeStock'] })}><option value="block">Block the bill</option><option value="allow">Allow (stock goes negative)</option></Select>}</Field>
          <Field label="Cashier discount limit" hint="Above this a manager must approve" error={errors.cashierDiscountLimitRate}>{(f) => <RateInput {...f} value={d.cashierDiscountLimitRate} onChange={(v) => set({ cashierDiscountLimitRate: v })} />}</Field>
          <Field label="Loyalty points per ₹100" hint="0 turns loyalty off" error={errors.loyaltyPointsPer100}>{(f) => <Input {...f} type="number" min={0} max={100} value={d.loyaltyPointsPer100} onChange={(e) => set({ loyaltyPointsPer100: Math.max(0, Number(e.target.value) || 0) })} />}</Field>
          <Field label="Value of one point (paise)" error={errors.loyaltyPointValueMinor}>{(f) => <Input {...f} type="number" min={0} max={10000} value={d.loyaltyPointValueMinor} onChange={(e) => set({ loyaltyPointValueMinor: Math.max(0, Number(e.target.value) || 0) })} />}</Field>
          <Field label="E-way bill needed above" hint="Dispatches worth more need an e-way bill number or a noted exemption" error={errors.ewayBillThresholdMinor}>{(f) => <MoneyInput {...f} value={d.ewayBillThresholdMinor ?? 5_000_000} onChange={(v) => set({ ewayBillThresholdMinor: v ?? 0 })} />}</Field>
          <Checkbox className="md:col-span-3" checked={Boolean(d.requirePurchaseOrder)} disabled={!hasOrders && !d.requirePurchaseOrder} onChange={(e) => set({ requirePurchaseOrder: e.target.checked })} label="Goods come in only against a purchase order"
            description={hasOrders ? 'Receiving without an approved order, or items that are not on it, is refused for everyone, on the web and on phones. Buying produce from farmers is not affected.' : 'Your plan does not include purchase orders.'} />
          <Checkbox className="md:col-span-3" checked={d.roundToRupee} onChange={(e) => set({ roundToRupee: e.target.checked })} label="Round bill totals to the nearest rupee" description="The round-off is shown on the invoice and posted to its own account." />
          <Field label="Invoice terms" optional className="md:col-span-3" error={errors.invoiceTerms} hint="Printed at the foot of invoices unless a layout sets its own">{(f) => (
            <textarea id={f.id} aria-describedby={f["aria-describedby"]} aria-invalid={f.invalid || undefined} rows={3} maxLength={1200} value={d.invoiceTerms ?? ''} onChange={(e) => set({ invoiceTerms: e.target.value })} placeholder="Goods once sold can be exchanged within 7 days with the bill."
              className="w-full rounded-control border border-line-strong bg-solid/90 px-3 py-2 text-[13px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />
          )}</Field>
        </fieldset>
      )}
    </Panel>
  );
}
