/**
 * Minimal public storefront for one organisation: browse, cart, checkout, order status.
 * Talks only to the public /store/:slug API; every price and total shown comes from the server.
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Minus, Package, Phone, Plus, Search, ShoppingBag, Store, Trash2, Truck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { API_ORIGIN, ApiError } from '../../../lib/api';
import { awake } from '../../../lib/wake';
import { cn } from '../../../lib/cn';
import { date, dateTime, money } from '../../../lib/format';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Select, Skeleton, toast, useDebounced } from '../../../ui';
import { newKey } from '../restaurant/payments';

interface StoreInfo {
  name: string; tagline?: string; accent: string; seller: { legalName?: string; gstin?: string; chargesGst?: boolean; city?: string; state?: string };
  payments: { cod: boolean; codMaxMinor: number | null; online: boolean; onlineLive: boolean }; shipping: { feeMinor: number; freeAboveMinor: number | null };
  support: { phone?: string; email?: string }; returnPolicy?: string; categories: string[]; states: { code: string; name: string }[];
}
interface Variant { key: string; label: string; priceMinor: number; mrpMinor: number | null; available: number }
interface Item { id: string; title: string; description: string; images: string[]; category: string | null; priceMinor: number; priceMaxMinor: number; inStock: boolean; variants: Variant[] }
interface Quote {
  lines: { key: string; productId: string; title: string; variantLabel: string; image: string | null; qty: number; unitPriceMinor: number; mrpMinor: number | null; discountMinor: number; totalMinor: number; available: number; ok: boolean }[];
  goodsMinor: number; discountMinor: number; shippingMinor: number; taxMinor: number; roundOffMinor: number; totalMinor: number; coupon: { code: string; description: string | null } | null; couponError: string | null; issues: string[];
}
interface CartLine { key: string; qty: number }

async function pub<T>(slug: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    if (!(await awake())) throw new Error('no answer');
    res = await fetch(`${API_ORIGIN}/api/v1/store/${encodeURIComponent(slug)}${path}`, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the store. Check your connection.');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error?.code ?? 'NETWORK', json.error?.message ?? 'Something went wrong', json.error?.details);
  return json as T;
}

function useCart(slug: string) {
  const storageKey = `gdf.cart.${slug}`;
  const [cart, setCart] = useState<CartLine[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x?.key === 'string' && Number.isInteger(x?.qty) && x.qty > 0).slice(0, 30) : [];
    } catch {
      return [];
    }
  });
  useEffect(() => localStorage.setItem(storageKey, JSON.stringify(cart)), [cart, storageKey]);
  const add = (key: string, qty: number) => setCart((c) => (c.some((x) => x.key === key) ? c.map((x) => (x.key === key ? { ...x, qty: Math.min(20, x.qty + qty) } : x)) : [...c, { key, qty }]));
  const setQty = (key: string, qty: number) => setCart((c) => (qty <= 0 ? c.filter((x) => x.key !== key) : c.map((x) => (x.key === key ? { ...x, qty: Math.min(20, qty) } : x))));
  return { cart, add, setQty, clear: () => setCart([]) };
}

function Shell({ info, children, cartCount, onCart }: { info?: StoreInfo; children: React.ReactNode; cartCount?: number; onCart?: () => void }) {
  const { slug = '' } = useParams();
  const accent = info?.accent ?? '#7c3aed';
  // dialogs and drawers render outside this tree, so the accent is also set on the document
  useEffect(() => {
    document.documentElement.style.setProperty('--store', accent);
    return () => {
      document.documentElement.style.removeProperty('--store');
    };
  }, [accent]);
  return (
    <div className="min-h-screen" style={{ ['--store' as string]: accent }}>
      <header className="sticky top-0 z-30 border-b border-line bg-solid">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Link to={`/shop/${slug}`} className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-[11px] text-white shadow-sm" style={{ background: accent }}><Store className="size-4.5" /></span>
            <span className="min-w-0"><span className="block truncate text-[16px] font-semibold tracking-tight">{info?.name ?? 'Store'}</span>{info?.tagline && <span className="block truncate text-2xs text-ink-3">{info.tagline}</span>}</span>
          </Link>
          <span className="flex-1" />
          {info?.support.phone && <a href={`tel:${info.support.phone}`} className="hidden items-center gap-1 text-[13px] text-ink-2 sm:inline-flex"><Phone className="size-3.5" />{info.support.phone}</a>}
          {onCart && (
            <button onClick={onCart} className="relative inline-flex h-9 items-center gap-1.5 rounded-control border border-line-strong bg-solid px-3 text-[13px] font-medium hover:border-[var(--store)]" aria-label={`Cart, ${cartCount ?? 0} items`}>
              <ShoppingBag className="size-4" /> Cart
              {!!cartCount && <span className="grid min-w-5 place-items-center rounded-full px-1 text-2xs font-bold text-white" style={{ background: accent }}>{cartCount}</span>}
            </button>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      {info && (
        <footer className="mx-auto max-w-6xl px-4 pb-8 text-2xs text-ink-3">
          Sold by {info.seller.legalName}{info.seller.city ? `, ${info.seller.city}` : ''}{info.seller.gstin ? ` · GSTIN ${info.seller.gstin}${info.seller.chargesGst ? ' · Prices include GST' : ''}` : ''}.{info.returnPolicy ? ` Returns: ${info.returnPolicy}` : ''}
        </footer>
      )}
    </div>
  );
}

const Placeholder = ({ title, className }: { title: string; className?: string }) => (
  <div className={cn('grid place-items-center bg-gradient-to-br from-[var(--store)]/25 via-white to-[var(--store)]/10 text-[var(--store)]', className)}><Package className="size-8 opacity-60" aria-label={title} /></div>
);

export function StorefrontPage() {
  const { slug = '' } = useParams();
  const info = useQuery({ queryKey: ['store', slug], queryFn: () => pub<StoreInfo>(slug, ''), retry: false });
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const dq = useDebounced(q);
  const items = useQuery({ queryKey: ['store', slug, 'items', dq, cat], queryFn: () => pub<{ items: Item[] }>(slug, `/products?${new URLSearchParams({ q: dq, category: cat })}`), enabled: info.isSuccess, placeholderData: (p) => p });
  const cart = useCart(slug);
  const [open, setOpen] = useState<Item | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  useEffect(() => { if (info.data) document.title = info.data.name; }, [info.data]);

  if (info.isLoading) return <Shell><div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-72 rounded-panel" />)}</div></Shell>;
  if (info.isError) return <Shell><div className="glass rounded-panel"><EmptyState icon={<Store className="size-6" />} title="This store is not available" body={(info.error as ApiError).status === 404 ? 'The link may be mistyped, or the store is closed right now.' : (info.error as Error).message} /></div></Shell>;
  const s = info.data!;
  return (
    <Shell info={s} cartCount={cart.cart.reduce((a, c) => a + c.qty, 0)} onCart={() => setCartOpen(true)}>
      <section className="relative mb-5 overflow-hidden rounded-[22px] p-6 text-white shadow-[var(--shadow-lift)]" style={{ background: `linear-gradient(135deg, ${s.accent}, #1e1b4b)` }}>
        <p className="text-2xs font-semibold tracking-[0.2em] uppercase opacity-80">{s.seller.city ?? 'Online store'}</p>
        <h1 className="mt-1 text-[26px] font-semibold tracking-tight">{s.name}</h1>
        {s.tagline && <p className="mt-1 max-w-xl text-[14px] opacity-90">{s.tagline}</p>}
        <div className="mt-3 flex flex-wrap gap-2 text-[12.5px]">
          {s.payments.cod && <span className="rounded-full bg-white/15 px-2.5 py-1">Cash on delivery{s.payments.codMaxMinor ? ` up to ${money(s.payments.codMaxMinor)}` : ''}</span>}
          <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1"><Truck className="size-3.5" />{s.shipping.feeMinor ? `Shipping ${money(s.shipping.feeMinor)}${s.shipping.freeAboveMinor ? `, free above ${money(s.shipping.freeAboveMinor)}` : ''}` : 'Free shipping'}</span>
        </div>
      </section>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative w-full max-w-xs"><Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-ink-3" aria-hidden /><Input aria-label="Search the store" className="pl-9" placeholder="Search sarees, dhotis…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Categories">
          {['', ...s.categories].map((c) => (
            <button key={c || 'all'} onClick={() => setCat(c)} aria-pressed={cat === c} className={cn('h-8 rounded-full border px-3 text-[12.5px] font-medium transition', cat === c ? 'border-transparent text-white' : 'border-line-strong bg-solid text-ink-2 hover:border-[var(--store)]')} style={cat === c ? { background: s.accent } : undefined}>{c || 'All'}</button>
          ))}
        </div>
      </div>
      {items.isLoading ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-72 rounded-panel" />)}</div>
        : items.isError ? <div className="glass rounded-panel"><ErrorState error={items.error} onRetry={() => items.refetch()} /></div>
        : !items.data?.items.length ? <div className="glass rounded-panel"><EmptyState icon={<Search className="size-6" />} title="Nothing found" body="Try another word or category." /></div>
        : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {items.data.items.map((it) => (
              <li key={it.id}>
                <button onClick={() => setOpen(it)} className="group glass flex h-full w-full flex-col overflow-hidden rounded-[18px] text-left transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] focus-visible:ring-4 focus-visible:ring-[var(--store)]/30 focus-visible:outline-none">
                  <div className="relative aspect-[4/5] w-full overflow-hidden bg-sunken">
                    {it.images[0] ? <img src={it.images[0]} alt={it.title} loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover transition duration-300 group-hover:scale-[1.03]" /> : <Placeholder title={it.title} className="size-full" />}
                    {!it.inStock && <span className="absolute top-2 left-2"><Badge tone="neutral">Sold out</Badge></span>}
                  </div>
                  <div className="flex flex-1 flex-col p-3">
                    {it.category && <p className="text-2xs text-ink-3">{it.category}</p>}
                    <p className="line-clamp-2 text-[14px] font-medium">{it.title}</p>
                    <p className="mt-auto pt-2 text-[15px] font-semibold tabular">{money(it.priceMinor)}{it.priceMaxMinor > it.priceMinor && <span className="text-[12px] font-normal text-ink-3"> onwards</span>}
                      {it.variants[0]?.mrpMinor && it.variants.length === 1 && <span className="ml-1.5 text-[12px] font-normal text-ink-3 line-through">{money(it.variants[0].mrpMinor)}</span>}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      {open && <ItemDialog item={open} gst={Boolean(info.data?.seller.chargesGst)} onClose={() => setOpen(null)} onAdd={(key, qty) => (cart.add(key, qty), toast.success(`${open.title} added to cart`), setOpen(null))} />}
      {cartOpen && <CartDrawer slug={slug} info={s} cart={cart} onClose={() => setCartOpen(false)} />}
    </Shell>
  );
}

function ItemDialog({ item, gst, onClose, onAdd }: { item: Item; gst: boolean; onClose: () => void; onAdd: (key: string, qty: number) => void }) {
  const [key, setKey] = useState(item.variants.find((v) => v.available > 0)?.key ?? item.variants[0]!.key);
  const [qty, setQty] = useState(1);
  const [img, setImg] = useState(0);
  const v = item.variants.find((x) => x.key === key)!;
  return (
    <Dialog open onClose={onClose} wide title={item.title}
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" disabled={v.available < 1} icon={<ShoppingBag className="size-4" />} onClick={() => onAdd(key, qty)}>{v.available < 1 ? 'Sold out' : `Add to cart · ${money(v.priceMinor * qty)}`}</Button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_1.1fr]">
        <div>
          {item.images[img] ? <img src={item.images[img]} alt={item.title} referrerPolicy="no-referrer" className="aspect-[4/5] w-full rounded-[14px] object-cover" /> : <Placeholder title={item.title} className="aspect-[4/5] w-full rounded-[14px]" />}
          {item.images.length > 1 && <div className="mt-2 flex gap-1.5">{item.images.map((src, i) => <button key={src} onClick={() => setImg(i)} aria-label={`Photo ${i + 1}`} className={cn('size-12 overflow-hidden rounded-[8px] border-2', i === img ? 'border-[var(--store)]' : 'border-transparent')}><img src={src} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /></button>)}</div>}
        </div>
        <div className="space-y-3 text-[13.5px]">
          <p className="text-[22px] font-semibold tabular">{money(v.priceMinor)} {v.mrpMinor && <span className="text-[14px] font-normal text-ink-3 line-through">{money(v.mrpMinor)}</span>}</p>
          {gst && <p className="text-2xs text-ink-3">Inclusive of GST</p>}
          {item.variants.length > 1 && (
            <div role="radiogroup" aria-label="Choose an option" className="flex flex-wrap gap-1.5">
              {item.variants.map((x) => (
                <button key={x.key} role="radio" aria-checked={x.key === key} onClick={() => (setKey(x.key), setQty(1))} disabled={x.available < 1}
                  className={cn('h-9 rounded-control border px-3 text-[13px] transition disabled:cursor-not-allowed disabled:opacity-40 disabled:line-through', x.key === key ? 'border-[var(--store)] bg-[var(--store)]/10 font-semibold' : 'border-line-strong bg-solid')}>{x.label}</button>
              ))}
            </div>
          )}
          <p className={cn('text-[12.5px] font-medium', v.available < 1 ? 'text-danger' : v.available <= 3 ? 'text-warning' : 'text-positive')}>{v.available < 1 ? 'Out of stock' : v.available <= 3 ? `Only ${v.available} left` : 'In stock'}</p>
          {v.available > 0 && <Stepper value={qty} max={Math.min(v.available, 20)} onChange={setQty} />}
          {item.description && <p className="whitespace-pre-line text-ink-2">{item.description}</p>}
        </div>
      </div>
    </Dialog>
  );
}

function Stepper({ value, max, onChange }: { value: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="inline-flex items-center rounded-control border border-line-strong bg-solid">
      <button className="grid size-8 place-items-center text-ink-2 disabled:opacity-40" aria-label="Fewer" disabled={value <= 1} onClick={() => onChange(value - 1)}><Minus className="size-3.5" /></button>
      <span className="w-8 text-center text-[13px] font-semibold tabular" aria-live="polite">{value}</span>
      <button className="grid size-8 place-items-center text-ink-2 disabled:opacity-40" aria-label="More" disabled={value >= max} onClick={() => onChange(value + 1)}><Plus className="size-3.5" /></button>
    </div>
  );
}

function CartDrawer({ slug, info, cart, onClose }: { slug: string; info: StoreInfo; cart: ReturnType<typeof useCart>; onClose: () => void }) {
  const navigate = useNavigate();
  const [step, setStep] = useState<'cart' | 'checkout'>('cart');
  const [coupon, setCoupon] = useState('');
  const [applied, setApplied] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', email: '', line1: '', line2: '', landmark: '', city: '', stateCode: '33', postalCode: '', note: '' });
  const [payment, setPayment] = useState<'cod' | 'online'>(info.payments.cod ? 'cod' : 'online');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [checkoutKey] = useState(newKey);
  const items = cart.cart;
  const stateCode = step === 'checkout' ? form.stateCode : undefined;
  const quote = useQuery({
    queryKey: ['store', slug, 'quote', items, applied, stateCode],
    queryFn: () => pub<Quote>(slug, '/cart/quote', { items, couponCode: applied || undefined, stateCode }),
    enabled: items.length > 0, placeholderData: (p) => p, retry: false,
  });
  const set = (k: keyof typeof form, v: string) => (setForm({ ...form, [k]: v }), setErrors((e) => ({ ...e, [`customer.${k}`]: '', [`address.${k}`]: '' })));
  const place = useMutation({
    mutationFn: () => pub<{ number: string; token: string }>(slug, '/orders', {
      checkoutKey, items, couponCode: quote.data?.coupon ? applied : undefined, paymentMethod: payment, note: form.note || undefined,
      customer: { name: form.name, phone: form.phone, email: form.email || undefined },
      address: { line1: form.line1, line2: form.line2 || undefined, landmark: form.landmark || undefined, city: form.city, stateCode: form.stateCode, postalCode: form.postalCode },
    }),
    onSuccess: (r) => (cart.clear(), navigate(`/shop/${slug}/order/${r.token}`)),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : undefined, toast.error(e)),
  });
  const q = quote.data;
  const blocked = !q || q.issues.length > 0 || !q.lines.every((l) => l.ok);
  const err = (k: string) => errors[`customer.${k}`] || errors[`address.${k}`] || undefined;
  return (
    <Drawer open onClose={onClose} width={480} title={step === 'cart' ? 'Your cart' : 'Checkout'} subtitle={step === 'checkout' ? 'Pay on delivery or online.' : undefined}
      footer={items.length ? (
        <div className="flex w-full items-center gap-2">
          <span className="mr-auto text-[13px]">Total <b className="text-[16px] tabular">{q ? money(q.totalMinor) : '—'}</b></span>
          {step === 'cart'
            ? <Button variant="primary" disabled={blocked || quote.isFetching} onClick={() => setStep('checkout')}>Checkout</Button>
            : <><Button onClick={() => setStep('cart')}>Back</Button><Button variant="primary" loading={place.isPending} disabled={blocked} onClick={() => place.mutate()}>Place order</Button></>}
        </div>
      ) : undefined}>
      {!items.length ? <EmptyState icon={<ShoppingBag className="size-6" />} title="Your cart is empty" body="Browse the collection and add something you love." />
        : quote.isError && !q ? <ErrorState error={quote.error} onRetry={() => quote.refetch()} />
        : !q ? <div className="space-y-2"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
        : step === 'cart' ? (
          <div className="space-y-3">
            {q.issues.map((i) => <p key={i} className="rounded-[10px] bg-warning-soft px-3 py-2 text-[12.5px] text-warning">{i}</p>)}
            <ul className="divide-y divide-line">
              {q.lines.map((l) => (
                <li key={l.key} className="flex gap-3 py-3">
                  {l.image ? <img src={l.image} alt="" referrerPolicy="no-referrer" className="size-16 rounded-[10px] object-cover" /> : <Placeholder title={l.title} className="size-16 rounded-[10px]" />}
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="font-medium">{l.title}</p>
                    {l.variantLabel && <p className="text-2xs text-ink-3">{l.variantLabel}</p>}
                    <div className="mt-1.5 flex items-center gap-2">
                      <Stepper value={l.qty} max={Math.max(1, Math.min(l.available, 20))} onChange={(n) => cart.setQty(l.key, n)} />
                      <button aria-label={`Remove ${l.title}`} onClick={() => cart.setQty(l.key, 0)} className="rounded p-1 text-ink-3 hover:text-danger"><Trash2 className="size-4" /></button>
                    </div>
                  </div>
                  <p className="text-[13px] font-semibold tabular">{money(l.totalMinor)}{l.discountMinor > 0 && <span className="block text-right text-2xs font-normal text-positive">−{money(l.discountMinor)}</span>}</p>
                </li>
              ))}
            </ul>
            {items.length > q.lines.length && <Button size="sm" variant="ghost" onClick={() => items.filter((c) => !q.lines.some((l) => l.key === c.key)).forEach((c) => cart.setQty(c.key, 0))}>Remove unavailable items</Button>}
            <div className="flex items-end gap-2">
              <Field label="Coupon code" error={q.couponError ?? undefined} className="flex-1">{(f) => <Input {...f} value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} placeholder="PONGAL10" />}</Field>
              <Button onClick={() => setApplied(coupon.trim())} disabled={!coupon.trim()}>Apply</Button>
            </div>
            {q.coupon && <p className="flex items-center gap-1 text-[12.5px] text-positive"><CheckCircle2 className="size-4" />{q.coupon.code} applied{q.coupon.description ? ` — ${q.coupon.description}` : ''}</p>}
            <Totals q={q} />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Full name" error={err('name')} className="col-span-2">{(f) => <Input {...f} autoComplete="name" value={form.name} onChange={(e) => set('name', e.target.value)} />}</Field>
              <Field label="Mobile number" error={err('phone')}>{(f) => <Input {...f} inputMode="numeric" autoComplete="tel-national" maxLength={10} value={form.phone} onChange={(e) => set('phone', e.target.value.replace(/\D/g, ''))} />}</Field>
              <Field label="Email" optional error={err('email')}>{(f) => <Input {...f} type="email" autoComplete="email" value={form.email} onChange={(e) => set('email', e.target.value)} />}</Field>
              <Field label="House, street" error={err('line1')} className="col-span-2">{(f) => <Input {...f} autoComplete="address-line1" value={form.line1} onChange={(e) => set('line1', e.target.value)} />}</Field>
              <Field label="Area" optional>{(f) => <Input {...f} autoComplete="address-line2" value={form.line2} onChange={(e) => set('line2', e.target.value)} />}</Field>
              <Field label="Landmark" optional>{(f) => <Input {...f} value={form.landmark} onChange={(e) => set('landmark', e.target.value)} />}</Field>
              <Field label="City" error={err('city')}>{(f) => <Input {...f} autoComplete="address-level2" value={form.city} onChange={(e) => set('city', e.target.value)} />}</Field>
              <Field label="PIN code" error={err('postalCode')}>{(f) => <Input {...f} inputMode="numeric" autoComplete="postal-code" maxLength={6} value={form.postalCode} onChange={(e) => set('postalCode', e.target.value.replace(/\D/g, ''))} />}</Field>
              <Field label="State" error={err('stateCode')} className="col-span-2">{(f) => <Select {...f} value={form.stateCode} onChange={(e) => set('stateCode', e.target.value)}>{info.states.map((st) => <option key={st.code} value={st.code}>{st.name}</option>)}</Select>}</Field>
              <Field label="Note for the seller" optional className="col-span-2">{(f) => <Input {...f} value={form.note} onChange={(e) => set('note', e.target.value)} placeholder="Gift wrap, delivery time…" />}</Field>
            </div>
            <fieldset className="space-y-1.5" aria-label="Payment">
              <legend className="mb-1 text-[13px] font-medium text-ink-2">Payment</legend>
              {info.payments.cod && <PayOption checked={payment === 'cod'} onChange={() => setPayment('cod')} title="Cash on delivery" body={info.payments.codMaxMinor ? `Available up to ${money(info.payments.codMaxMinor)}` : 'Pay the courier when it arrives'} />}
              {info.payments.online && <PayOption checked={payment === 'online'} onChange={() => setPayment('online')} title="Pay online (UPI / bank)" body="The store confirms your payment before dispatch." />}
              {errors.paymentMethod && <p className="text-[12px] text-danger">{errors.paymentMethod}</p>}
            </fieldset>
            <Totals q={q} />
          </div>
        )}
    </Drawer>
  );
}

const PayOption = ({ checked, onChange, title, body }: { checked: boolean; onChange: () => void; title: string; body: string }) => (
  <label className={cn('flex cursor-pointer items-start gap-2.5 rounded-[12px] border p-3 text-[13px] transition', checked ? 'border-[var(--store)] bg-[var(--store)]/5' : 'border-line')}>
    <input type="radio" name="payment" className="mt-0.5 accent-[var(--store)]" checked={checked} onChange={onChange} />
    <span><span className="block font-medium">{title}</span><span className="text-2xs text-ink-3">{body}</span></span>
  </label>
);

function Totals({ q }: { q: Quote }) {
  return (
    <dl className="space-y-1 rounded-[12px] bg-sunken/70 p-3 text-[13px]">
      <div className="flex justify-between"><dt>Items</dt><dd className="tabular">{money(q.goodsMinor)}</dd></div>
      {q.discountMinor > 0 && <div className="flex justify-between text-positive"><dt>Coupon {q.coupon?.code}</dt><dd className="tabular">−{money(q.discountMinor)}</dd></div>}
      <div className="flex justify-between"><dt>Shipping</dt><dd className="tabular">{q.shippingMinor ? money(q.shippingMinor) : 'Free'}</dd></div>
      {!!q.roundOffMinor && <div className="flex justify-between text-ink-3"><dt>Round off</dt><dd className="tabular">{money(q.roundOffMinor)}</dd></div>}
      <div className="flex justify-between border-t border-line pt-1 text-[15px] font-semibold"><dt>Total</dt><dd className="tabular">{money(q.totalMinor)}</dd></div>
      {q.taxMinor > 0 && <p className="text-2xs text-ink-3">Includes GST of {money(q.taxMinor)}</p>}
    </dl>
  );
}

interface PublicOrder {
  number: string; status: string; placedAt: string; customerName: string; shipTo: { city: string; state: string; postalCode: string };
  items: { title: string; variantLabel?: string; image: string | null; qty: number; unitPriceMinor: number; amountMinor: number }[];
  goodsMinor: number; discountMinor: number; couponCode: string | null; shippingMinor: number; taxMinor: number; totalMinor: number;
  paymentMethod: 'cod' | 'online'; paymentStatus: string; invoiceNumber: string | null; courier: { name: string; awb: string; trackingUrl: string | null } | null; timeline: { status: string; at: string }[];
}

const PUBLIC_STATUS: Record<string, string> = { new: 'Order placed', confirmed: 'Confirmed', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled', rto: 'Returned to seller', returned: 'Returned' };

export function OrderStatusPage() {
  const { slug = '', token = '' } = useParams();
  const info = useQuery({ queryKey: ['store', slug], queryFn: () => pub<StoreInfo>(slug, ''), retry: false });
  const order = useQuery({ queryKey: ['store', slug, 'order', token], queryFn: () => pub<PublicOrder>(slug, `/orders/${encodeURIComponent(token)}`), retry: false, refetchInterval: 60_000 });
  const o = order.data;
  const steps = ['new', 'confirmed', 'packed', 'shipped', 'delivered'];
  const reached = useMemo(() => new Map((o?.timeline ?? []).map((t) => [t.status, t.at])), [o]);
  return (
    <Shell info={info.data}>
      {order.isLoading ? <Skeleton className="h-96 rounded-panel" />
        : order.isError ? <div className="glass rounded-panel"><EmptyState title="Order not found" body="Check the link from your confirmation." action={<Link to={`/shop/${slug}`}><Button>Back to the store</Button></Link>} /></div>
        : o && (
          <div className="mx-auto max-w-2xl space-y-4">
            <div className="glass rounded-panel p-5 text-center">
              <CheckCircle2 className="mx-auto size-10 text-positive" />
              <h1 className="mt-2 text-[20px] font-semibold">Thank you, {o.customerName.split(' ')[0]}!</h1>
              <p className="text-[13px] text-ink-3">Order <b className="font-mono text-ink">{o.number}</b> · placed {dateTime(o.placedAt)} · delivering to {o.shipTo.city} {o.shipTo.postalCode}</p>
              <p className="mt-2 text-[13px]">{o.paymentMethod === 'cod' ? `Pay ${money(o.totalMinor)} in cash when it arrives.` : o.paymentStatus === 'paid' ? 'Payment received.' : 'Your online payment is awaiting confirmation by the store; they will contact you before dispatch.'}</p>
              <p className="mt-1 text-2xs text-ink-3">Bookmark this page to track your order.</p>
            </div>
            <div className="glass rounded-panel p-5">
              {['cancelled', 'rto', 'returned'].includes(o.status) ? <Badge tone="warning">{PUBLIC_STATUS[o.status]}</Badge> : (
                <ol className="grid grid-cols-5 gap-1" aria-label="Order progress">
                  {steps.map((st) => (
                    <li key={st} className="text-center">
                      <span className={cn('mx-auto mb-1 block h-1.5 rounded-full', reached.has(st) ? '' : 'bg-line')} style={reached.has(st) ? { background: info.data?.accent ?? '#7c3aed' } : undefined} />
                      <span className={cn('text-2xs', reached.has(st) ? 'font-semibold' : 'text-ink-3')}>{PUBLIC_STATUS[st]}</span>
                      {reached.get(st) && <span className="block text-[10.5px] text-ink-3">{date(reached.get(st))}</span>}
                    </li>
                  ))}
                </ol>
              )}
              {o.courier && <p className="mt-3 text-[13px]"><Truck className="mr-1 inline size-4" />{o.courier.name} · <span className="font-mono">{o.courier.awb}</span>{o.courier.trackingUrl && <a className="ml-1 text-brand hover:underline" href={o.courier.trackingUrl} target="_blank" rel="noreferrer noopener">Track parcel</a>}</p>}
              {o.invoiceNumber && <p className="mt-1 text-2xs text-ink-3">GST invoice {o.invoiceNumber}</p>}
            </div>
            <div className="glass rounded-panel p-5">
              <ul className="divide-y divide-line">
                {o.items.map((i, k) => <li key={k} className="flex justify-between gap-3 py-2 text-[13px]"><span>{i.qty} × {i.title}{i.variantLabel ? <span className="text-ink-3"> ({i.variantLabel})</span> : ''}</span><span className="tabular">{money(i.amountMinor)}</span></li>)}
              </ul>
              <dl className="mt-2 space-y-1 text-[13px]">
                <div className="flex justify-between"><dt>Items</dt><dd className="tabular">{money(o.goodsMinor)}</dd></div>
                {o.discountMinor > 0 && <div className="flex justify-between text-positive"><dt>Coupon {o.couponCode}</dt><dd>−{money(o.discountMinor)}</dd></div>}
                <div className="flex justify-between"><dt>Shipping</dt><dd>{o.shippingMinor ? money(o.shippingMinor) : 'Free'}</dd></div>
                <div className="flex justify-between border-t border-line pt-1 text-[15px] font-semibold"><dt>Total</dt><dd className="tabular">{money(o.totalMinor)}</dd></div>
              </dl>
            </div>
            <div className="text-center"><Link to={`/shop/${slug}`}><Button>Continue shopping</Button></Link></div>
          </div>
        )}
    </Shell>
  );
}
