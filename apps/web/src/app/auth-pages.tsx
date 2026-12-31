import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Boxes, Building2, Landmark, ScanBarcode, Users, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { experienceFor, mayChoose, SIZE_SYSTEMS, tradeSetupSchema, type TradeSetup } from '@godevsflow/shared/industry';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { INDUSTRIES } from '@godevsflow/shared/modules';
import { emailSchema, loginSchema, passwordSchema, registerSchema } from '@godevsflow/shared/schemas';
import { API_ORIGIN, ApiError, tenantApi } from '../lib/api';
import { awake } from '../lib/wake';
import { applyServerErrors } from '../lib/forms';
import { INDUSTRY_LABEL } from '../lib/format';
import { useTenant, type TenantSession } from '../lib/session';
import { Button, Field, Input, PasswordInput, Select } from '../ui';
import { BrandLogo } from '../ui/brand';

export function AuthFrame({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 min-h-screen bg-solid lg:grid-cols-[minmax(460px,1fr)_1.1fr]">
      <main className="flex flex-col px-6 py-6 sm:px-12 sm:py-8">
        <Link to="/" className="self-start" aria-label="GoDevsFlow home"><BrandLogo className="h-[54px] w-auto" /></Link>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="anim-fade w-full max-w-[400px]">{children}</div>
        </div>
        <p className="text-[13px] text-ink-3"><Link to="/privacy" className="hover:underline">Privacy</Link> · <Link to="/terms" className="hover:underline">Terms</Link> · © {new Date().getFullYear()} TeamGoDevs · teamgodevs.in</p>
      </main>
      <aside className="glass-dark hidden text-white lg:block">{aside ?? <LedgerAside />}</aside>
    </div>
  );
}

/** Product panel: what the platform does — no stock imagery, no invented metrics. */
function LedgerAside() {
  const rows: [string, string, LucideIcon][] = [
    ['Billing & POS', 'Keyboard-first counters, GST invoices, thermal & A4 printing', ScanBarcode],
    ['Inventory', 'Batches, expiry, serials, transfers and audited movements', Boxes],
    ['Accounts', 'Double-entry books, GST summary, P&L and balance sheet', Landmark],
    ['People', 'Employee records, attendance and leave', Users],
  ];
  return (
    <div className="flex h-full flex-col justify-center px-12 xl:px-20">
      <h2 className="max-w-lg text-[38px] leading-[1.15] font-semibold tracking-[-0.02em]">Run billing, stock, accounts and people from <span className="text-brand-mint">the same books.</span></h2>
      <ul className="mt-10 max-w-lg divide-y divide-rail-line border-y border-rail-line">
        {rows.map(([k, v, Icon]) => (
          <li key={k} className="flex items-start gap-4 py-4">
            <Icon className="mt-0.5 size-5 shrink-0 text-brand-mint" strokeWidth={1.75} aria-hidden />
            <span>
              <span className="block text-[15px] font-semibold">{k}</span>
              <span className="mt-0.5 block text-[14px] text-rail-ink-2">{v}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const linkClass = 'inline-block font-medium text-brand hover:underline pointer-coarse:py-2';

/** The page's name in the browser tab, after home/head.ts has set the general one for the address. */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · GoDevsFlow`;
  }, [title]);
}

/** Says next to the button what went wrong; a message in the corner is gone after a few seconds. */
function FormError({ children }: { children?: string }) {
  return children ? <p role="alert" className="anim-fade rounded-control bg-danger-soft px-3 py-2 text-[13px] text-danger">{children}</p> : null;
}

type LoginValues = z.input<typeof loginSchema>;

export function LoginPage() {
  usePageTitle('Sign in');
  const navigate = useNavigate();
  const setSession = useTenant((s) => s.setSession);
  const [orgChoices, setOrgChoices] = useState<{ name: string; slug: string }[] | null>(null);
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  const { register, handleSubmit, formState, setError, setValue } = form;

  const onSubmit = handleSubmit(async (values) => {
    try {
      const res = await tenantApi.post<{ accessToken: string; session: TenantSession }>('/auth/login', values);
      setSession(res.accessToken, res.session);
      void navigate('/app', { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CONFLICT' && Array.isArray(e.details?.organizations)) {
        setOrgChoices(e.details.organizations as { name: string; slug: string }[]);
        return;
      }
      if (e instanceof ApiError && !e.details?.fields) {
        setError('root', { message: e.message });
        return;
      }
      applyServerErrors(e, setError);
    }
  });

  return (
    <AuthFrame>
      <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.015em]">Sign in</h1>
      <p className="mt-1 text-ink-3">Use the email you registered with, or the one your business gave you.</p>
      <form onSubmit={onSubmit} className="mt-7 flex flex-col gap-4" noValidate>
        <Field label="Work email" error={formState.errors.email?.message}>
          {(p) => <Input {...p} {...register('email')} type="email" autoComplete="username" autoFocus />}
        </Field>
        <Field label="Password" error={formState.errors.password?.message}>
          {(p) => <PasswordInput {...p} {...register('password')} autoComplete="current-password" />}
        </Field>
        <Link to="/forgot-password" className={`-mt-2 self-start text-[13px] ${linkClass}`}>Forgot your password?</Link>
        {orgChoices && (
          <fieldset className="anim-fade rounded-control border border-line bg-panel p-3">
            <legend className="px-1 text-[13px] font-medium">This email belongs to more than one organisation</legend>
            <div className="mt-1 flex flex-col gap-1">
              {orgChoices.map((o) => (
                <button
                  key={o.slug}
                  type="button"
                  onClick={() => {
                    setValue('organizationSlug', o.slug);
                    void onSubmit();
                  }}
                  className="flex items-center justify-between rounded px-2 py-2 text-left hover:bg-sunken"
                >
                  <span className="flex items-center gap-2">
                    <Building2 className="size-4 text-ink-3" />
                    {o.name}
                  </span>
                  <ArrowRight className="size-4 text-ink-3" />
                </button>
              ))}
            </div>
          </fieldset>
        )}
        <FormError>{formState.errors.root?.message}</FormError>
        <Button type="submit" variant="primary" size="lg" loading={formState.isSubmitting}>
          Sign in
        </Button>
      </form>
      <p className="mt-6 text-[13px] text-ink-3">
        New to GoDevsFlow?{' '}
        <Link to="/register" className={linkClass}>
          Register your business
        </Link>
        <br />
        Cannot sign in?{' '}
        <Link to="/contact" className={linkClass}>
          Get help
        </Link>
      </p>
    </AuthFrame>
  );
}

const businessStep = registerSchema.shape.organization;
const ownerStep = z.object({ name: z.string().trim().min(2, 'Enter your full name').max(100), email: emailSchema, password: passwordSchema });

interface PublicTrade { key: string; name: string | null; about: string | null }
interface PublicPlan { code: string; name: string; trialDays: number; priceMonthlyMinor: number }

/** Plans on offer, for the plan chosen on the homepage (absent or unknown: the default plan, chosen by the server). */
function usePublicPlans() {
  const [catalog, setCatalog] = useState<{ plans: PublicPlan[] | null; defaultPlan?: string; trades?: PublicTrade[] }>({ plans: null });
  useEffect(() => {
    let live = true;
    // The form does not wait longer than this for the plans. They still appear when a server that was asleep has started.
    const t = setTimeout(() => setCatalog((c) => (c.plans ? c : { plans: [] })), 5_000);
    void awake()
      .then((ok) => (ok ? fetch(`${API_ORIGIN}/api/v1/public/catalog`, { signal: AbortSignal.timeout(5_000) }) : null))
      .then((r) => (r?.ok ? r.json() : null))
      .then((d: { plans: PublicPlan[]; defaultPlan?: string; industries?: PublicTrade[] } | null) => live && setCatalog({ plans: d?.plans ?? [], defaultPlan: d?.defaultPlan, trades: d?.industries }))
      .catch(() => live && setCatalog({ plans: [] }));
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, []);
  return catalog;
}

export function RegisterPage() {
  usePageTitle('Register your business');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const setSession = useTenant((s) => s.setSession);
  const location = useLocation();
  const [business, setBusiness] = useState<z.output<typeof businessStep> | null>(null);
  // The step is part of the browser's history, so Back leads to the first step and what was typed stays. After a reload
  // the business details are gone, so it starts at the first step again.
  const step = business && (location.state as { step?: number } | null)?.step === 2 ? 2 : 1;
  const setStep = (to: 1 | 2) => void (to === 1 ? navigate(-1) : navigate({ search: location.search, hash: location.hash }, { state: { step: 2 } }));
  const { plans, defaultPlan, trades } = usePublicPlans();
  const wanted = params.get('plan');
  const [planCode, setPlanCode] = useState<string | null>(null);
  const chosen = plans?.find((p) => p.code === (planCode ?? wanted)) ?? (wanted ? null : plans?.find((p) => p.code === defaultPlan)) ?? null;
  // Without a list to check against, send the plan of the link: the server refuses one that is not on sale. Leaving it
  // out would start another plan than the one that was clicked.
  const code = chosen?.code ?? (plans?.length ? null : wanted);
  const industryParam = params.get('industry');
  const startIndustry = (INDUSTRIES as readonly string[]).includes(industryParam ?? '') ? (industryParam as (typeof INDUSTRIES)[number]) : 'retail';
  const bForm = useForm<z.input<typeof businessStep>>({ resolver: zodResolver(businessStep), defaultValues: { name: '', industry: startIndustry, gstin: '', city: '', state: '' } });
  const trade = useWatch({ control: bForm.control, name: 'industry' });
  // Trades still being tried are offered only when the server says so. Until it has answered, they are left out.
  const offered = INDUSTRIES.filter((i) => (trades ? trades.some((t) => t.key === i) : mayChoose(i)) || i === trade);
  const asks = experienceFor(trade)?.asksAtSignup;
  const [setup, setSetup] = useState<TradeSetup>(() => tradeSetupSchema.parse({}));
  // Behind the #, so that it is not sent to the server that delivers the page.
  const [invitation] = useState(() => new URLSearchParams(location.hash.slice(1)).get('invitation'));
  const oForm = useForm<z.input<typeof ownerStep>>({ resolver: zodResolver(ownerStep), defaultValues: { name: '', email: '', password: '' } });

  const submitOwner = oForm.handleSubmit(async (owner) => {
    try {
      const res = await tenantApi.post<{ accessToken: string; session: TenantSession }>('/auth/register', { ...(code ? { planCode: code } : {}), ...(experienceFor(business?.industry)?.asksAtSignup ? { setup } : {}), ...(invitation ? { invitation } : {}), organization: business, owner });
      setSession(res.accessToken, res.session);
      void navigate('/app', { replace: true });
    } catch (e) {
      if (e instanceof ApiError && !e.details?.fields) {
        oForm.setError('root', { message: e.message });
        return;
      }
      const handled = applyServerErrors(e, oForm.setError, { 'owner.name': 'name', 'owner.email': 'email', 'owner.password': 'password' });
      if (e instanceof ApiError && e.details?.fields?.invitation) oForm.setError('root', { message: e.message });
      if (handled && e instanceof ApiError && Object.keys(e.details?.fields ?? {}).some((k) => k.startsWith('organization.'))) setStep(1);
    }
  });

  return (
    <AuthFrame>
      <p className="text-[12px] font-medium text-ink-3">Step {step} of 2</p>
      <h1 className="mt-1 text-[28px] leading-9 font-semibold tracking-[-0.015em]">{step === 1 ? 'Your business' : 'Your owner account'}</h1>
      <p className="mt-1 text-ink-3">{step === 1 ? 'A main branch and store are created for you. You can add more later.' : 'You will be the Owner, with full control of the organisation.'}</p>
      {invitation && <p className="mt-4 rounded-control bg-sunken px-3 py-2 text-[13px]">You are invited to try {experienceFor(startIndustry)?.name ?? 'this trade'}. Sign up with the email address this link was sent to.</p>}
      {plans && plans.length > 1 && (
        <label className="mt-4 flex items-center justify-between gap-3 rounded-control bg-brand-soft px-3 py-2 text-[13px]">
          <span className="text-ink-2">Free trial of</span>
          <select
            className="rounded-[6px] border border-line-strong bg-white py-1 pl-2 pr-7 font-medium text-ink"
            value={chosen?.code ?? ''}
            onChange={(e) => setPlanCode(e.target.value || null)}
            aria-label="Plan for the free trial"
          >
            {!chosen && <option value="">Choose a plan</option>}
            {plans.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name} · {p.trialDays} days free
              </option>
            ))}
          </select>
        </label>
      )}

      {step === 1 ? (
        <form
          key="b"
          noValidate
          className="anim-fade mt-7 flex flex-col gap-4"
          onSubmit={bForm.handleSubmit((v) => {
            setBusiness(v);
            setStep(2);
          })}
        >
          <Field label="Business name" error={bForm.formState.errors.name?.message}>
            {(p) => <Input {...p} {...bForm.register('name')} autoFocus autoComplete="organization" />}
          </Field>
          <Field label="Industry" error={bForm.formState.errors.industry?.message} hint={trades?.find((t) => t.key === trade)?.about ?? experienceFor(trade)?.about ?? 'Used to suggest modules. You can change modules any time.'}>
            {(p) => (
              <Select {...p} {...bForm.register('industry')}>
                {offered.map((i) => (
                  <option key={i} value={i}>
                    {INDUSTRY_LABEL[i]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {asks && (
            <fieldset className="grid grid-cols-1 gap-3 rounded-control border border-line p-3 sm:grid-cols-2">
              <legend className="px-1 text-[13px] font-medium">About your shop</legend>
              <Field label="You sell to" hint={setup.sells === 'retail_wholesale' ? 'What you can do for dealers depends on your plan' : undefined}>
                {(p) => <Select {...p} value={setup.sells} onChange={(e) => setSetup({ ...setup, sells: e.target.value as TradeSetup['sells'] })}><option value="retail_only">Customers in the shop</option><option value="retail_wholesale">Customers and dealers</option></Select>}
              </Field>
              <Field label="Sizes are in" hint="Each style can have its own">
                {(p) => <Select {...p} value={setup.sizeSystem} onChange={(e) => setSetup({ ...setup, sizeSystem: e.target.value as TradeSetup['sizeSystem'] })}>{SIZE_SYSTEMS.map((s) => <option key={s}>{s}</option>)}</Select>}
              </Field>
              <Field label="Shops" hint={setup.shops === 'several' ? 'Start with the main one and add the others later. Your plan says how many' : undefined}>
                {(p) => <Select {...p} value={setup.shops} onChange={(e) => setSetup({ ...setup, shops: e.target.value as TradeSetup['shops'] })}><option value="one">One</option><option value="several">More than one</option></Select>}
              </Field>
              <Field label="Stock is kept">
                {(p) => <Select {...p} value={setup.stock} onChange={(e) => setSetup({ ...setup, stock: e.target.value as TradeSetup['stock'] })}><option value="shop">In the shop</option><option value="stock_room">Also in a stock room</option></Select>}
              </Field>
            </fieldset>
          )}
          <Field label="GSTIN" optional error={bForm.formState.errors.gstin?.message}>
            {(p) => <Input {...p} {...bForm.register('gstin')} className="font-mono uppercase" maxLength={15} placeholder="33ABCDE1234F1Z5" />}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="City" optional error={bForm.formState.errors.city?.message}>
              {(p) => <Input {...p} {...bForm.register('city')} autoComplete="address-level2" />}
            </Field>
            <Field label="State" optional error={bForm.formState.errors.state?.message}>
              {(p) => <Input {...p} {...bForm.register('state')} autoComplete="address-level1" />}
            </Field>
          </div>
          <Button type="submit" variant="primary" size="lg" className="mt-1">
            Continue
          </Button>
        </form>
      ) : (
        <form key="o" noValidate onSubmit={submitOwner} className="anim-fade mt-7 flex flex-col gap-4">
          <Field label="Full name" error={oForm.formState.errors.name?.message}>
            {(p) => <Input {...p} {...oForm.register('name')} autoFocus autoComplete="name" />}
          </Field>
          <Field label="Work email" error={oForm.formState.errors.email?.message}>
            {(p) => <Input {...p} {...oForm.register('email')} type="email" autoComplete="email" />}
          </Field>
          <Field label="Password" error={oForm.formState.errors.password?.message} hint="At least 10 characters with a letter and a number.">
            {(p) => <PasswordInput {...p} {...oForm.register('password')} autoComplete="new-password" />}
          </Field>
          <FormError>{oForm.formState.errors.root?.message}</FormError>
          <div className="mt-1 flex gap-2">
            <Button size="lg" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button type="submit" variant="primary" size="lg" className="flex-1" loading={oForm.formState.isSubmitting}>
              Create organisation
            </Button>
          </div>
          <p className="text-[12px] text-ink-3">Starts a free trial. No payment details needed. By creating the organisation you accept the <Link to="/terms" className="underline">terms</Link> and <Link to="/privacy" className="underline">privacy policy</Link>.</p>
        </form>
      )}
      <p className="mt-6 text-[13px] text-ink-3">
        Already registered?{' '}
        <Link to="/login" className={linkClass}>
          Sign in
        </Link>
      </p>
    </AuthFrame>
  );
}
