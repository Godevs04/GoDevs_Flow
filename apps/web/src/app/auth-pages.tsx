import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Building2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { INDUSTRIES } from '@godevsflow/shared/modules';
import { emailSchema, loginSchema, passwordSchema, registerSchema } from '@godevsflow/shared/schemas';
import { ApiError, tenantApi } from '../lib/api';
import { applyServerErrors } from '../lib/forms';
import { INDUSTRY_LABEL } from '../lib/format';
import { useTenant, type TenantSession } from '../lib/session';
import { Button, Field, Input, Select } from '../ui';
import { BrandLogo } from '../ui/brand';

export function AuthFrame({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(420px,540px)_1fr]">
      <div className="aurora" aria-hidden />
      <main className="relative flex flex-col px-8 py-8 sm:px-14">
        <Link to="/" className="self-start" aria-label="GoDevsFlow home"><BrandLogo className="h-[54px] w-auto" /></Link>
        <div className="flex flex-1 items-center">
          <div className="glass anim-pop w-full max-w-[380px] rounded-[20px] p-7">{children}</div>
        </div>
        <p className="text-[12px] text-ink-3">© {new Date().getFullYear()} TeamGoDevs · teamgodevs.in</p>
      </main>
      <aside className="glass-dark relative hidden overflow-hidden text-white lg:block">{aside ?? <LedgerAside />}</aside>
    </div>
  );
}

/** Product panel: what the platform does — no stock imagery, no invented metrics. */
function LedgerAside() {
  const rows: [string, string, string][] = [
    ['Billing & POS', 'Keyboard-first counters, GST invoices, thermal & A4 printing', 'from-[#007f4c] to-[#16C784]'],
    ['Inventory', 'Batches, expiry, serials, transfers and audited movements', 'from-[#0ea5a0] to-[#2f6fdc]'],
    ['Accounts', 'Double-entry books, GST summary, P&L and balance sheet', 'from-[#f59e0b] to-[#ef4444]'],
    ['People', 'Attendance, leave and payroll with PF, ESI and PT', 'from-[#ec4899] to-[#8b5cf6]'],
    ['Industry packs', 'Restaurant KOT & kitchen display, pharmacy, manufacturing, service desk', 'from-[#22c55e] to-[#0ea5a0]'],
  ];
  return (
    <div className="relative flex h-full flex-col justify-center px-16">
      <div className="pointer-events-none absolute -top-40 -right-20 size-[520px] rounded-full bg-[#00B86B]/35 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -bottom-40 -left-20 size-[460px] rounded-full bg-[#0ea5a0]/30 blur-3xl" aria-hidden />
      <p className="relative text-[12px] font-semibold tracking-[0.14em] text-white/50 uppercase">One platform · switched on by module</p>
      <h2 className="relative mt-3 max-w-lg text-[32px] leading-[1.15] font-semibold tracking-[-0.025em]">Run billing, stock, accounts and people from <span className="bg-gradient-to-r from-[#65E6B0] via-[#16C784] to-[#5eead4] bg-clip-text text-transparent">the same books.</span></h2>
      <ul className="relative mt-10 max-w-lg space-y-2.5">
        {rows.map(([k, v, tone], i) => (
          <li key={k} className="anim-rise flex items-center gap-4 rounded-[14px] border border-white/10 bg-white/[0.05] p-3 backdrop-blur" style={{ animationDelay: `${120 + i * 70}ms` }}>
            <span className={`size-9 shrink-0 rounded-[10px] bg-gradient-to-br ${tone} shadow-lg`} aria-hidden />
            <span>
              <span className="block text-[14px] font-semibold">{k}</span>
              <span className="block text-[12.5px] text-white/55">{v}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type LoginValues = z.input<typeof loginSchema>;

export function LoginPage() {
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
      if (e instanceof ApiError && (e.code === 'UNAUTHENTICATED' || e.code === 'RATE_LIMITED' || e.code === 'TENANT_SUSPENDED')) {
        setError('root', { message: e.message });
        return;
      }
      applyServerErrors(e, setError);
    }
  });

  return (
    <AuthFrame>
      <h1 className="text-[22px] font-semibold tracking-[-0.01em]">Sign in</h1>
      <p className="mt-1 text-ink-3">Use the email your organisation admin registered for you.</p>
      <form onSubmit={onSubmit} className="mt-7 flex flex-col gap-4" noValidate>
        <Field label="Work email" error={formState.errors.email?.message}>
          {(p) => <Input {...p} {...register('email')} type="email" autoComplete="username" autoFocus />}
        </Field>
        <Field label="Password" error={formState.errors.password?.message}>
          {(p) => <Input {...p} {...register('password')} type="password" autoComplete="current-password" />}
        </Field>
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
        {formState.errors.root && (
          <p role="alert" className="anim-fade rounded-control bg-danger-soft px-3 py-2 text-[13px] text-danger">
            {formState.errors.root.message}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" loading={formState.isSubmitting}>
          Sign in
        </Button>
      </form>
      <p className="mt-6 text-[13px] text-ink-3">
        New to GoDevsFlow?{' '}
        <Link to="/register" className="font-medium text-brand hover:underline">
          Register your business
        </Link>
      </p>
    </AuthFrame>
  );
}

const businessStep = registerSchema.shape.organization;
const ownerStep = z.object({ name: z.string().trim().min(2, 'Enter your full name').max(100), email: emailSchema, password: passwordSchema });

interface PublicPlan { code: string; name: string; trialDays: number; priceMonthlyMinor: number }

/** Plans on offer, for the plan chosen on the homepage (absent or unknown: the default plan, chosen by the server). */
function usePublicPlans() {
  const [plans, setPlans] = useState<PublicPlan[] | null>(null);
  useEffect(() => {
    let live = true;
    fetch('/api/v1/public/catalog')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { plans: PublicPlan[] } | null) => live && setPlans(d?.plans ?? []))
      .catch(() => live && setPlans([]));
    return () => {
      live = false;
    };
  }, []);
  return plans;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const setSession = useTenant((s) => s.setSession);
  const [step, setStep] = useState<1 | 2>(1);
  const [business, setBusiness] = useState<z.output<typeof businessStep> | null>(null);
  const plans = usePublicPlans();
  const wanted = params.get('plan');
  const [planCode, setPlanCode] = useState<string | null>(null);
  const chosen = plans?.find((p) => p.code === (planCode ?? wanted)) ?? null;
  const industryParam = params.get('industry');
  const startIndustry = (INDUSTRIES as readonly string[]).includes(industryParam ?? '') ? (industryParam as (typeof INDUSTRIES)[number]) : 'retail';
  const bForm = useForm<z.input<typeof businessStep>>({ resolver: zodResolver(businessStep), defaultValues: { name: '', industry: startIndustry, gstin: '', city: '', state: '' } });
  const oForm = useForm<z.input<typeof ownerStep>>({ resolver: zodResolver(ownerStep), defaultValues: { name: '', email: '', password: '' } });

  const submitOwner = oForm.handleSubmit(async (owner) => {
    try {
      const res = await tenantApi.post<{ accessToken: string; session: TenantSession }>('/auth/register', { ...(chosen ? { planCode: chosen.code } : {}), organization: business, owner });
      setSession(res.accessToken, res.session);
      void navigate('/app', { replace: true });
    } catch (e) {
      const handled = applyServerErrors(e, oForm.setError, { 'owner.name': 'name', 'owner.email': 'email', 'owner.password': 'password' });
      if (handled && e instanceof ApiError && Object.keys(e.details?.fields ?? {}).some((k) => k.startsWith('organization.'))) setStep(1);
    }
  });

  return (
    <AuthFrame>
      <p className="text-[12px] font-medium text-ink-3">Step {step} of 2</p>
      <h1 className="mt-1 text-[22px] font-semibold tracking-[-0.01em]">{step === 1 ? 'Your business' : 'Your owner account'}</h1>
      <p className="mt-1 text-ink-3">{step === 1 ? 'A main branch and store are created for you. You can add more later.' : 'You will be the Owner, with full control of the organisation.'}</p>
      {plans && plans.length > 1 && (
        <label className="mt-4 flex items-center justify-between gap-3 rounded-[12px] bg-brand-soft/70 px-3 py-2 text-[13px]">
          <span className="text-ink-2">Free trial of</span>
          <select
            className="rounded-[8px] border border-line bg-white px-2 py-1 font-medium text-ink"
            value={chosen?.code ?? ''}
            onChange={(e) => setPlanCode(e.target.value || null)}
            aria-label="Plan for the free trial"
          >
            {!chosen && <option value="">Recommended plan</option>}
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
          <Field label="Industry" error={bForm.formState.errors.industry?.message} hint="Used to suggest modules. You can change modules any time.">
            {(p) => (
              <Select {...p} {...bForm.register('industry')}>
                {INDUSTRIES.map((i) => (
                  <option key={i} value={i}>
                    {INDUSTRY_LABEL[i]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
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
            {(p) => <Input {...p} {...oForm.register('password')} type="password" autoComplete="new-password" />}
          </Field>
          <div className="mt-1 flex gap-2">
            <Button size="lg" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button type="submit" variant="primary" size="lg" className="flex-1" loading={oForm.formState.isSubmitting}>
              Create organisation
            </Button>
          </div>
          <p className="text-[12px] text-ink-3">Starts a free trial. No payment details needed.</p>
        </form>
      )}
      <p className="mt-6 text-[13px] text-ink-3">
        Already registered?{' '}
        <Link to="/login" className="font-medium text-brand hover:underline">
          Sign in
        </Link>
      </p>
    </AuthFrame>
  );
}
