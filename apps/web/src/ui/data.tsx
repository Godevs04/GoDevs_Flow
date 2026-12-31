import type { ProductDetails } from '@godevsflow/shared/industry';
import { useQuery } from '@tanstack/react-query';
import { animate, motion, useMotionValue, useTransform } from 'motion/react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Search, TrendingDown, TrendingUp, X } from 'lucide-react';
import { Link } from 'react-router';
import { forwardRef, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { parseDecimal, toDecimalString } from '@godevsflow/shared/money';
import { tenantApi } from '../lib/api';
import { cn } from '../lib/cn';
import { money } from '../lib/format';

// ---------------------------------------------------------------- hooks

export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

// ---------------------------------------------------------------- tabs

export function Tabs<T extends string>({ value, onChange, items, className }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[]; className?: string }) {
  const id = useId();
  const strip = useRef<HTMLDivElement>(null);
  // With more tabs than fit, a tab opened by its address would otherwise lie outside the strip.
  useEffect(() => {
    const el = strip.current, on = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && on && (on.offsetLeft < el.scrollLeft || on.offsetLeft + on.offsetWidth > el.scrollLeft + el.clientWidth)) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  }, [value]);
  return (
    <div ref={strip} role="tablist" className={cn('relative inline-flex items-center max-w-full gap-0.5 overflow-x-auto rounded-control border border-line bg-sunken p-0.5', className)}>
      {items.map((t) => {
        const active = t.value === value;
        return (
          <button key={t.value} role="tab" aria-selected={active} onClick={() => onChange(t.value)} className={cn('relative h-8 shrink-0 rounded-[6px] px-3 text-[13px] font-medium pointer-coarse:min-h-10 whitespace-nowrap transition-colors', active ? 'text-brand-strong' : 'text-ink-2 hover:text-ink')}>
            {active && <motion.span layoutId={`tab-${id}`} className="absolute inset-0 rounded-[6px] border border-line-strong bg-solid" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
            <span className="relative flex items-center gap-1.5">
              {t.label}
              {t.count !== undefined && <span className={cn('rounded-full px-1.5 text-2xs tabular', active ? 'bg-brand-soft text-brand' : 'bg-line text-ink-3')}>{t.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- numbers

/** Animated money/number (respects reduced motion through MotionConfig). */
export function CountUp({ value, format = (n: number) => money(Math.round(n)) }: { value: number; format?: (n: number) => string }) {
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    const c = animate(mv, value, { duration: 0.7, ease: [0.2, 0.8, 0.2, 1] });
    return () => c.stop();
  }, [value, mv]);
  return <motion.span className="tabular">{text}</motion.span>;
}

const tileTones = {
  brand: 'bg-brand-soft text-brand',
  accent: 'bg-accent-soft text-accent',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  neutral: 'bg-sunken text-ink-2',
};

/** KPI tile: white card, tinted icon square, large figure, a change pill. Linked tiles show ↗. */
export function StatTile({ label, value, sub, icon, tone = 'brand', trend, children, className, to }: {
  label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: keyof typeof tileTones; trend?: number | null; children?: ReactNode; className?: string; to?: string;
}) {
  const body = (
    <>
      <div className="flex min-h-8 items-center gap-2.5">
        {icon && <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-control [&>svg]:size-[18px]', tileTones[tone])} aria-hidden>{icon}</span>}
        <p className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink-2">{label}</p>
        {to && <ArrowUpRight className="size-4 shrink-0 text-ink-3 transition-colors group-hover:text-brand" aria-hidden />}
      </div>
      <p className="mt-3 text-[28px] leading-9 font-semibold tracking-[-0.02em] text-ink tabular">{value}</p>
      {(sub || (trend !== undefined && trend !== null)) && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-3">
          {trend !== undefined && trend !== null && (
            <span className={cn('inline-flex items-center gap-1 rounded-[5px] px-1.5 py-px font-semibold tabular', trend >= 0 ? 'bg-positive-soft text-positive' : 'bg-danger-soft text-danger')}>
              {trend >= 0 ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />}
              <span className="sr-only">{trend >= 0 ? 'Up' : 'Down'}</span> {Math.abs(trend).toFixed(1)}%
            </span>
          )}
          {sub}
        </div>
      )}
      {children && <div className="mt-3">{children}</div>}
    </>
  );
  const cls = cn('anim-rise group relative block rounded-panel border border-line bg-solid p-4', to && 'transition-colors hover:border-brand', className);
  return to ? <Link to={to} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

// ---------------------------------------------------------------- charts (SVG, no dependency)

export function BarChart({ data, height = 140, format = money, accent = '#007f4c', label }: { data: { key: string; label: string; value: number; sub?: string }[]; height?: number; format?: (n: number) => string; accent?: string; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <figure aria-label={label} className="relative">
      <svg viewBox={`0 0 ${data.length * 24} ${height}`} preserveAspectRatio="none" className="h-[var(--h)] w-full overflow-visible" style={{ ['--h' as string]: `${height}px` }} role="img" aria-hidden>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={0} x2={data.length * 24} y1={height * g} y2={height * g} stroke="#e2e8f0" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />)}
        <line x1={0} x2={data.length * 24} y1={height} y2={height} stroke="#cbd5e1" vectorEffect="non-scaling-stroke" />
        {data.map((d, i) => {
          const h = Math.max(d.value > 0 ? 4 : 0, (d.value / max) * (height - 4));
          const last = i === data.length - 1;
          return (
            <g key={d.key} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {/* Full-height hover target; tinted while hovered. */}
              <rect x={i * 24} width="24" y={0} height={height} fill={hover === i ? '#f1f5f9' : 'transparent'} />
              <motion.rect x={i * 24 + 4} width="16" rx="1.5" fill={hover === i || last ? accent : `${accent}80`}
                initial={{ y: height, height: 0 }} animate={{ y: height - h, height: h }} transition={{ delay: i * 0.025, type: 'spring', stiffness: 220, damping: 26 }} />
            </g>
          );
        })}
      </svg>
      <div className="mt-2 flex justify-between text-2xs text-ink-3">
        <span>{data[0]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
      {hover !== null && data[hover] && (
        <div className="pointer-events-none absolute -top-2 rounded-[6px] bg-ink px-2.5 py-1.5 text-[12.5px] text-white" style={{ left: `calc(${((hover + 0.5) / data.length) * 100}% - 50px)`, minWidth: 100 }}>
          <p className="font-semibold tabular">{format(data[hover].value)}</p>
          <p className="text-white/75">{data[hover].label}{data[hover].sub ? ` · ${data[hover].sub}` : ''}</p>
        </div>
      )}
      <figcaption className="sr-only">{label}: {data.map((d) => `${d.label} ${format(d.value)}`).join(', ')}</figcaption>
    </figure>
  );
}

const MIX_COLORS = ['#007f4c', '#2563eb', '#f97316', '#6d3fd4', '#db2777', '#0ea5a0', '#64748b'];

/** Horizontal stacked share bar with legend — for payment mix and similar parts-of-whole. */
export function ShareBar({ parts, format = money }: { parts: { label: string; value: number }[]; format?: (n: number) => string }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  if (!total) return <p className="text-[13px] text-ink-3">Nothing yet.</p>;
  return (
    <div>
      <div className="flex h-3 gap-px overflow-hidden rounded-[4px] bg-sunken">
        {parts.map((p, i) => (
          <motion.div key={p.label} initial={{ width: 0 }} animate={{ width: `${(Math.max(0, p.value) / total) * 100}%` }} transition={{ duration: 0.6, delay: i * 0.05 }} style={{ background: MIX_COLORS[i % MIX_COLORS.length] }} />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12.5px]">
        {parts.map((p, i) => (
          <li key={p.label} className="flex items-center gap-2">
            <span className="size-2.5 rounded-[3px]" style={{ background: MIX_COLORS[i % MIX_COLORS.length] }} />
            <span className="text-ink-2 capitalize">{p.label.replace('_', ' ')}</span>
            <span className="ml-auto font-medium tabular">{format(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- inputs

const inputBase = 'h-9 w-full rounded-control border border-line-strong bg-solid px-3 text-ink placeholder:text-ink-3 transition-[border-color,box-shadow] focus:border-brand focus:ring-3 focus:ring-brand/20 focus:outline-none pointer-coarse:min-h-11 disabled:bg-sunken';

/** Rupee input that stores integer paise; parses text exactly (no floating point). */
export const MoneyInput = forwardRef<HTMLInputElement, { value: number | null | undefined; onChange: (minor: number | null) => void; invalid?: boolean; className?: string; placeholder?: string; id?: string; disabled?: boolean; autoFocus?: boolean; 'aria-label'?: string; 'aria-describedby'?: string; onKeyDown?: React.KeyboardEventHandler<HTMLInputElement> }>(
  function MoneyInput({ value, onChange, invalid, className, ...rest }, ref) {
    const [text, setText] = useState(value == null ? '' : toDecimalString(BigInt(value)));
    const last = useRef(value);
    useEffect(() => {
      if (value !== last.current) {
        setText(value == null ? '' : toDecimalString(BigInt(value)));
        last.current = value;
      }
    }, [value]);
    return (
      <div className={cn('relative', className)}>
        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3">₹</span>
        <input ref={ref} inputMode="decimal" value={text} aria-invalid={invalid || undefined}
          onChange={(e) => {
            const t = e.target.value.replace(/[^\d.]/g, '');
            if (!/^\d*\.?\d{0,2}$/.test(t)) return;
            setText(t);
            const v = t === '' || t === '.' ? null : Number(parseDecimal(t));
            last.current = v;
            onChange(v);
          }}
          className={cn(inputBase, 'pl-7 text-right tabular', invalid && 'border-danger')} {...rest} />
      </div>
    );
  },
);

/** Quantity input in milli-units (3 decimals). */
export const QtyInput = forwardRef<HTMLInputElement, { value: number | null | undefined; onChange: (milli: number | null) => void; invalid?: boolean; disabled?: boolean; className?: string; unit?: string; id?: string; 'aria-label'?: string; autoFocus?: boolean; onBlur?: () => void; onKeyDown?: React.KeyboardEventHandler<HTMLInputElement> }>(
  function QtyInput({ value, onChange, invalid, className, unit, ...rest }, ref) {
    const [text, setText] = useState(value == null ? '' : toDecimalString(BigInt(value), 3).replace(/\.?0+$/, ''));
    const last = useRef(value);
    useEffect(() => {
      if (value !== last.current) {
        setText(value == null ? '' : toDecimalString(BigInt(value), 3).replace(/\.?0+$/, ''));
        last.current = value;
      }
    }, [value]);
    return (
      <div className={cn('relative', className)}>
        <input ref={ref} inputMode="decimal" value={text} aria-invalid={invalid || undefined}
          onChange={(e) => {
            const t = e.target.value.replace(/[^\d.]/g, '');
            if (!/^\d*\.?\d{0,3}$/.test(t)) return;
            setText(t);
            const v = t === '' || t === '.' ? null : Number(parseDecimal(t, 3));
            last.current = v;
            onChange(v);
          }}
          className={cn(inputBase, 'text-right tabular', unit && 'pr-10', invalid && 'border-danger')} {...rest} />
        {unit && <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[12px] text-ink-3">{unit}</span>}
      </div>
    );
  },
);

/** Percentage input stored as RATE_SCALE (1800 = 18%). */
export function RateInput({ value, onChange, className, id }: { value: number | null | undefined; onChange: (v: number) => void; className?: string; id?: string }) {
  return <QtyInput id={id} className={className} unit="%" value={value == null ? null : value * 10} onChange={(m) => onChange(Math.min(10_000, Math.round((m ?? 0) / 10)))} />;
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className, autoFocus, inputRef }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; autoFocus?: boolean; inputRef?: React.Ref<HTMLInputElement> }) {
  return (
    <div className={cn('relative w-full max-w-xs', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
      <input ref={inputRef} autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={cn(inputBase, 'pr-8 pl-9')} />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => onChange('')} className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded text-ink-3 hover:text-ink">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit) return null;
  return (
    <div className="flex items-center justify-between border-t border-line px-4 py-2 text-[12.5px] text-ink-3">
      <span className="tabular">{((page - 1) * limit + 1).toLocaleString('en-IN')}–{Math.min(page * limit, total).toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}</span>
      <div className="flex gap-1">
        <button disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page" className="flex size-8 items-center justify-center rounded-control border border-line text-ink-2 transition-colors hover:bg-sunken disabled:opacity-40 pointer-coarse:size-11"><ChevronLeft className="size-4" /></button>
        <button disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page" className="flex size-8 items-center justify-center rounded-control border border-line text-ink-2 transition-colors hover:bg-sunken disabled:opacity-40 pointer-coarse:size-11"><ChevronRight className="size-4" /></button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- entity pickers

interface PickerProps<T> {
  path: string;
  value: T | null;
  onChange: (v: T | null) => void;
  render: (v: T) => ReactNode;
  label: (v: T) => string;
  placeholder?: string;
  query?: Record<string, string>;
  invalid?: boolean;
  id?: string;
  className?: string;
  footer?: (q: string, close: () => void) => ReactNode;
}

/** Async combobox over a list endpoint (`{ items }`), keyboard navigable. */
export function EntityPicker<T extends { id: string }>({ path, value, onChange, render, label, placeholder = 'Search…', query, invalid, id, className, footer }: PickerProps<T>) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const dq = useDebounced(q, 200);
  const list = useQuery({ queryKey: [path, 'picker', dq, query], queryFn: () => tenantApi.get<{ items: T[] }>(path, { q: dq, limit: 20, ...query }), enabled: open });
  const items = list.data?.items ?? [];
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  const pick = (v: T) => {
    onChange(v);
    setOpen(false);
    setQ('');
  };
  return (
    <div ref={boxRef} className={cn('relative', className)}>
      {value && !open ? (
        <button type="button" id={id} onClick={() => setOpen(true)} className={cn(inputBase, 'flex items-center justify-between text-left', invalid && 'border-danger')}>
          <span className="truncate">{label(value)}</span>
          <X className="size-3.5 shrink-0 text-ink-3 hover:text-ink" onClick={(e) => (e.stopPropagation(), onChange(null))} aria-label="Clear" />
        </button>
      ) : (
        <input id={id} autoFocus={open} value={q} placeholder={placeholder} role="combobox" aria-expanded={open} aria-autocomplete="list"
          onFocus={() => setOpen(true)} onChange={(e) => (setQ(e.target.value), setActive(0), setOpen(true))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === 'Enter' && items[active]) { e.preventDefault(); pick(items[active]); }
            if (e.key === 'Escape') setOpen(false);
          }}
          className={cn(inputBase, invalid && 'border-danger')} />
      )}
      {open && (
        <div className="anim-pop absolute z-30 mt-1 max-h-72 w-full min-w-[260px] overflow-y-auto rounded-control border border-line bg-solid p-1 shadow-[var(--shadow-lift)]" role="listbox">
          {list.isLoading && <p className="px-3 py-3 text-[13px] text-ink-3">Searching…</p>}
          {!list.isLoading && !items.length && <p className="px-3 py-3 text-[13px] text-ink-3">No match{q ? ` for “${q}”` : ''}.</p>}
          {items.map((it, i) => (
            <button type="button" key={it.id} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => pick(it)} className={cn('flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-[13px]', i === active && 'bg-sunken')}>
              {render(it)}
            </button>
          ))}
          {footer && <div className="border-t border-line p-1">{footer(q, () => setOpen(false))}</div>}
        </div>
      )}
    </div>
  );
}

/** A case, box or bundle an item is bought or sold in. */
export interface Pack { id: string; name: string; sizeMilli: number; barcode?: string | null; salePriceMinor?: number | null; mrpMinor?: number | null; forPurchase: boolean; forSale: boolean }

export interface ProductLite { packs?: Pack[]; mrpExempt?: boolean; id: string; name: string; sku: string; barcode?: string; unit: string; salePriceMinor: number; mrpMinor?: number; purchasePriceMinor?: number; avgCostMinor?: number; taxRate: number; priceIncludesTax: boolean; kind: string; tracking: 'none' | 'batch' | 'serial'; stockMilli?: number; hsn?: string; trackInventory?: boolean; drug?: { schedule?: string; genericName?: string }; menu?: { station?: string; foodType?: string; modifiers?: { name: string; priceMinor: number }[] }; attributes?: Record<string, string>; /** Set on a design and on its sizes: the id of the design. */ variantGroupId?: string | null; variantCount?: number; details?: ProductDetails | null; categoryId?: string; isWeighed?: boolean; wholesalePriceMinor?: number; offer?: { priceMinor: number } | null; warrantyMonths?: number; status?: string; reorderLevelMilli?: number; cessRate?: number }

export function ProductPicker({ value, onChange, kinds, id, invalid, placeholder = 'Search item, SKU or barcode', className }: { value: ProductLite | null; onChange: (p: ProductLite | null) => void; kinds?: string; id?: string; invalid?: boolean; placeholder?: string; className?: string }) {
  return (
    <EntityPicker<ProductLite> id={id} invalid={invalid} className={className} path="/products" value={value} onChange={onChange} placeholder={placeholder} query={kinds ? { kind: kinds } : undefined}
      label={(p) => `${p.name} · ${p.sku}`}
      render={(p) => (
        <>
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="block text-2xs text-ink-3">{p.sku}{p.tracking !== 'none' ? ` · ${p.tracking}` : ''}</span></span>
          <span className="text-right text-2xs text-ink-3 tabular">{money(p.salePriceMinor)}<br />{p.stockMilli !== undefined && p.kind !== 'service' ? `${(p.stockMilli / 1000).toLocaleString('en-IN')} ${p.unit}` : ''}</span>
        </>
      )} />
  );
}

export interface PartyLite { id: string; name: string; phone?: string; gstin?: string; priceListId?: string | null; balanceMinor?: number; creditLimitMinor?: number; priceTier?: string; loyaltyPoints?: number; measurements?: Record<string, string> }

export function PartyPicker({ kind, value, onChange, id, invalid, placeholder, footer }: { kind: 'customers' | 'suppliers'; value: PartyLite | null; onChange: (p: PartyLite | null) => void; id?: string; invalid?: boolean; placeholder?: string; footer?: PickerProps<PartyLite>['footer'] }) {
  return (
    <EntityPicker<PartyLite> id={id} invalid={invalid} path={`/${kind}`} value={value} onChange={onChange} placeholder={placeholder ?? (kind === 'customers' ? 'Customer name or phone' : 'Supplier name')} footer={footer}
      label={(p) => (p.phone ? `${p.name} · ${p.phone}` : p.name)}
      render={(p) => (
        <>
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="block text-2xs text-ink-3">{[p.phone, p.gstin].filter(Boolean).join(' · ') || '—'}</span></span>
          {!!p.balanceMinor && <span className="text-2xs font-medium text-warning tabular">{money(p.balanceMinor)} due</span>}
        </>
      )} />
  );
}

/** Small helper for consistent qty display. */
export const qty = (milli?: number | null, unit?: string) => (milli == null ? '—' : `${(milli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ''}`);
export const pct = (rate?: number | null) => (rate == null ? '—' : `${(rate / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`);

export function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function minutesSince(v: string | Date, now = Date.now()) {
  return Math.max(0, Math.floor((now - new Date(v).getTime()) / 60_000));
}

export function useMemoSum<T>(rows: T[] | undefined, fn: (r: T) => number) {
  return useMemo(() => (rows ?? []).reduce((a, r) => a + fn(r), 0), [rows, fn]);
}
