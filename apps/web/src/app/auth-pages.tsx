import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Building2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { INDUSTRIES } from '@godevsflow/shared/modules';
import { emailSchema, loginSchema, passwordSchema, registerSchema } from '@godevsflow/shared/schemas';
import { ApiError, tenantApi } from '../lib/api';
import { applyServerErrors } from '../lib/forms';
import { INDUSTRY_LABEL } from '../lib/format';
import { useTenant, type TenantSession } from '../lib/session';
import { Button, Field, Input, Select } from '../ui';

function Wordmark() {
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="7" fill="#0f5257" />
        <path d="M9 11h14M9 16h9M9 21h14" stroke="#f6f5f2" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <span className="text-[15px] font-semibold tracking-[-0.01em]">GoDevsFlow</span>
    </div>
  );
}

export function AuthFrame({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(420px,520px)_1fr]">
      <main className="flex flex-col px-8 py-8 sm:px-14">
        <Wordmark />
        <div className="flex flex-1 items-center">
          <div className="w-full max-w-[360px]">{children}</div>
        </div>
        <p className="text-[12px] text-ink-3">© {new Date().getFullYear()} TeamGoDevs · teamgodevs.in</p>
      </main>
      <aside className="hidden border-l border-line bg-panel lg:block">{aside ?? <LedgerAside />}</aside>
    </div>
  );
}

/** A quiet, typographic panel describing the product — no stock imagery, no invented metrics. */
function LedgerAside() {
  const rows = [
    ['Billing & POS', 'Keyboard-first counters, GST-ready invoices'],
    ['Inventory', 'Batches, serials, transfers, auditable movements'],
    ['Accounts', 'Double-entry ledger, statements, reconciliation'],
    ['People', 'Attendance, leave and payroll'],
    ['Industry packs', 'Restaurant, retail, pharmacy, manufacturing and more'],
  ];
  return (
    <div className="flex h-full flex-col justify-center px-16">
      <p className="text-[12px] font-medium tracking-[0.08em] text-ink-3 uppercase">One platform, switched on by module</p>
      <h2 className="mt-3 max-w-md text-[26px] leading-tight font-semibold tracking-[-0.02em]">Run billing, stock, accounts and people from the same books.</h2>
      <dl className="mt-10 max-w-lg divide-y divide-line border-y border-line">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[150px_1fr] py-3 text-[13px]">
            <dt className="font-medium">{k}</dt>
            <dd className="text-ink-3">{v}</dd>
          </div>
        ))}
      </dl>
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
      navigate('/app', { replace: true });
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

export function RegisterPage() {
  const navigate = useNavigate();
  const setSession = useTenant((s) => s.setSession);
  const [step, setStep] = useState<1 | 2>(1);
  const [business, setBusiness] = useState<z.output<typeof businessStep> | null>(null);
  const bForm = useForm<z.input<typeof businessStep>>({ resolver: zodResolver(businessStep), defaultValues: { name: '', industry: 'retail', gstin: '', city: '', state: '' } });
  const oForm = useForm<z.input<typeof ownerStep>>({ resolver: zodResolver(ownerStep), defaultValues: { name: '', email: '', password: '' } });

  const submitOwner = oForm.handleSubmit(async (owner) => {
    try {
      const res = await tenantApi.post<{ accessToken: string; session: TenantSession }>('/auth/register', { organization: business, owner });
      setSession(res.accessToken, res.session);
      navigate('/app', { replace: true });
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
