import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { z } from 'zod';
import { emailSchema, passwordSchema } from '@godevsflow/shared/schemas';
import { ApiError, tenantApi } from '../lib/api';
import { applyServerErrors } from '../lib/forms';
import { useTenant, type TenantSession } from '../lib/session';
import { Button, Field, Input, toast } from '../ui';
import { AuthFrame, usePageTitle } from './auth-pages';

const heading = 'text-[28px] leading-9 font-semibold tracking-[-0.015em]';
const textLink = 'font-medium text-brand hover:underline';
const message = (e: unknown) => (e instanceof ApiError ? e.message : 'We could not reach the server. Check your connection and try again.');

function Problem({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="anim-fade rounded-control bg-danger-soft px-3 py-2 text-[13px] text-danger">{children}</p>;
}

/** The secret part of a link, read once and then taken out of the address bar and the browser's history. */
function useLinkToken() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '');
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);
  return token;
}

const askSchema = z.object({ email: emailSchema });

export function ForgotPasswordPage() {
  usePageTitle('Forgot your password?');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { register, handleSubmit, formState, setError } = useForm<z.input<typeof askSchema>>({ resolver: zodResolver(askSchema), defaultValues: { email: '' } });
  const submit = handleSubmit(async ({ email }) => {
    try {
      await tenantApi.post('/auth/forgot-password', { email });
      setSentTo(email);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) applyServerErrors(e, setError);
      else setError('root', { message: message(e) });
    }
  });
  return (
    <AuthFrame>
      {sentTo ? (
        <div role="status">
          <h1 className={heading}>Look in your inbox</h1>
          <p className="mt-2 text-ink-2">If <strong className="font-semibold break-words">{sentTo}</strong> has a GoDevsFlow account, a link to choose a new password is on its way. It works once, for 1 hour.</p>
          <p className="mt-3 text-[13px] text-ink-3">Nothing there after a few minutes? Look in the spam folder, check the spelling, or ask the owner of your business which email you were registered with.</p>
          <Button size="lg" className="mt-6" onClick={() => setSentTo(null)}>Try another email</Button>
        </div>
      ) : (
        <>
          <h1 className={heading}>Forgot your password?</h1>
          <p className="mt-1 text-ink-3">Enter the email you sign in with. We send you a link to choose a new password.</p>
          <form onSubmit={submit} className="mt-7 flex flex-col gap-4" noValidate>
            <Field label="Work email" error={formState.errors.email?.message}>
              {(p) => <Input {...p} {...register('email')} type="email" autoComplete="username" autoFocus />}
            </Field>
            {formState.errors.root && <Problem>{formState.errors.root.message}</Problem>}
            <Button type="submit" variant="primary" size="lg" loading={formState.isSubmitting}>Send the link</Button>
          </form>
        </>
      )}
      <p className="mt-6 text-[13px] text-ink-3"><Link to="/login" className={textLink}>Back to sign in</Link></p>
    </AuthFrame>
  );
}

const choose = z.object({ password: passwordSchema, repeat: z.string() }).refine((v) => v.password === v.repeat, { path: ['repeat'], message: 'The two passwords are not the same' });

export function ResetPasswordPage() {
  usePageTitle('Choose a new password');
  const token = useLinkToken();
  const [email, setEmail] = useState<string | null>(null);
  const [dead, setDead] = useState<string | null>(token ? null : 'This link is not complete. Open it from the message again, or ask for a new one.');
  const { register, handleSubmit, formState, setError } = useForm<z.input<typeof choose>>({ resolver: zodResolver(choose), defaultValues: { password: '', repeat: '' } });
  const submit = handleSubmit(async ({ password }) => {
    try {
      const r = await tenantApi.post<{ email: string }>('/auth/reset-password', { token, password });
      // Every session has ended on the server, this browser's too.
      useTenant.getState().setSession(null, null);
      setEmail(r.email);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setDead(e.message);
      else if (e instanceof ApiError && e.status === 422 && e.details?.fields?.password) applyServerErrors(e, setError);
      else setError('root', { message: message(e) });
    }
  });
  return (
    <AuthFrame>
      {email ? (
        <div role="status">
          <h1 className={heading}>Your new password is set</h1>
          <p className="mt-2 text-ink-2">All devices were signed out. Sign in as <strong className="font-semibold break-words">{email}</strong> with the new password.</p>
          <Link to="/login" className="mt-6 inline-flex h-11 items-center rounded-control bg-brand px-5 font-semibold text-white hover:opacity-90">Sign in</Link>
        </div>
      ) : dead ? (
        <>
          <h1 className={heading}>This link does not work</h1>
          <p role="alert" className="mt-2 text-ink-2">{dead}</p>
          <p className="mt-6 text-[13px]"><Link to="/forgot-password" className={textLink}>Ask for a new link</Link></p>
        </>
      ) : (
        <>
          <h1 className={heading}>Choose a new password</h1>
          <p className="mt-1 text-ink-3">You will be signed out on all devices.</p>
          <form onSubmit={submit} className="mt-7 flex flex-col gap-4" noValidate>
            <Field label="New password" error={formState.errors.password?.message} hint="At least 10 characters with a letter and a number.">
              {(p) => <Input {...p} {...register('password')} type="password" autoComplete="new-password" autoFocus />}
            </Field>
            <Field label="New password again" error={formState.errors.repeat?.message}>
              {(p) => <Input {...p} {...register('repeat')} type="password" autoComplete="new-password" />}
            </Field>
            {formState.errors.root && <Problem>{formState.errors.root.message}</Problem>}
            <Button type="submit" variant="primary" size="lg" loading={formState.isSubmitting}>Save the new password</Button>
          </form>
        </>
      )}
    </AuthFrame>
  );
}

export function VerifyEmailPage() {
  usePageTitle('Confirm your email');
  const token = useLinkToken();
  const [state, setState] = useState<'busy' | 'done' | { problem: string; again: boolean }>(token ? 'busy' : { problem: 'This link is not complete. Open it from the message again.', again: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    let live = true;
    // Asking twice with one link is harmless: the server answers that the address is confirmed.
    tenantApi.post('/auth/verify-email', { token }).then(
      () => live && setState('done'),
      (e: unknown) => live && setState({ problem: message(e), again: !(e instanceof ApiError && e.status < 500 && e.status !== 429) }),
    );
    return () => {
      live = false;
    };
  }, [token, attempt]);
  return (
    <AuthFrame>
      {state === 'busy' ? (
        <p role="status" className="text-ink-2">Confirming your email address…</p>
      ) : state === 'done' ? (
        <div role="status">
          <h1 className={heading}>Your email is confirmed</h1>
          <p className="mt-2 text-ink-2">Thank you. We can now reach you about your account.</p>
          <Link to="/app" className="mt-6 inline-flex h-11 items-center rounded-control bg-brand px-5 font-semibold text-white hover:opacity-90">Open GoDevsFlow</Link>
        </div>
      ) : (
        <>
          <h1 className={heading}>Your email is not confirmed yet</h1>
          <p role="alert" className="mt-2 text-ink-2">{state.problem}</p>
          {state.again && <Button size="lg" className="mt-6" onClick={() => { setState('busy'); setAttempt((n) => n + 1); }}>Try again</Button>}
          <p className="mt-6 text-[13px] text-ink-3"><Link to="/app" className={textLink}>Open GoDevsFlow</Link> and choose “Send the link again” at the top of the page.</p>
        </>
      )}
    </AuthFrame>
  );
}

/** Asks an owner to confirm their address, and staff once an alert could not be mailed to them. Nothing is blocked meanwhile. */
export function ConfirmEmailBar() {
  const session = useTenant((s) => s.session);
  const [busy, setBusy] = useState(false);
  const open = Boolean(session?.confirmEmail);
  useEffect(() => {
    if (!open) return;
    // The link opens in another tab. Coming back to this one, see whether it is done.
    const look = () => void tenantApi.get<TenantSession>('/auth/me').then((s) => {
      const now = useTenant.getState().session;
      if (!s.confirmEmail && now?.user.id === s.user.id) useTenant.setState({ session: { ...now, confirmEmail: false } });
    }, () => undefined);
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [open]);
  if (!session || !open) return null;
  const send = async () => {
    setBusy(true);
    try {
      const r = await tenantApi.post<{ status: 'sent' | 'confirmed' }>('/auth/verify-email/send', {});
      if (r.status === 'confirmed') useTenant.setState({ session: { ...session, confirmEmail: false } });
      else toast.success(`We sent the link to ${session.user.email}`);
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  };
  // An owner got the link when registering. Staff were added by somebody else and have had none.
  const owner = session.grants.includes('*');
  return (
    <div role="status" className="border-b border-line bg-sunken px-5 py-1.5 text-[13px] text-ink-2">
      {owner ? 'Please confirm your email: open the link we sent to ' : 'To get alerts by email, confirm your address '}<span className="font-medium break-all">{session.user.email}</span>.{' '}
      <button type="button" disabled={busy} onClick={() => void send()} className="font-semibold underline disabled:opacity-60">{owner ? 'Send the link again' : 'Send me a link'}</button>
    </div>
  );
}
