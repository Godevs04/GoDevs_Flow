import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../lib/api';
import { useTenant, type TenantSession } from '../lib/session';
import { Button, Field, Input, PasswordInput } from '../ui';
import { LINK, List, Mail, Section, TextPage } from './layout';

interface Info { isOwner: boolean; organizationName: string; closureDays: number; closure: { reference: string; dueAt: string } | null }
type Step =
  | { at: 'sign-in'; orgs?: { name: string; slug: string }[] }
  | { at: 'confirm'; info: Info }
  | { at: 'deleted'; reference: string };

const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

/** Public: works without the app and without being signed in. Signing in here is what proves who is asking. */
export function DeleteAccountPage() {
  const setSession = useTenant((s) => s.setSession);
  const [step, setStep] = useState<Step>({ at: 'sign-in' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      const orgs = e instanceof ApiError && e.code === 'CONFLICT' ? (e.details?.organizations as { name: string; slug: string }[] | undefined) : undefined;
      if (orgs) setStep({ at: 'sign-in', orgs });
      else setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };
  const load = async () => setStep({ at: 'confirm', info: await tenantApi.get<Info>('/account/deletion') });
  const signIn = (organizationSlug?: string) => run(async () => {
    const r = await tenantApi.post<{ accessToken: string; session: TenantSession }>('/auth/login', { email, password, organizationSlug });
    setSession(r.accessToken, r.session);
    await load();
  });
  const remove = () => run(async () => {
    const r = await tenantApi.post<{ reference: string }>('/account/deletion', { password, confirm: typed.trim() });
    setSession(null, null);
    setPassword('');
    setStep({ at: 'deleted', reference: r.reference });
  });
  const close = () => run(async () => {
    await tenantApi.post('/account/business-closure', { password, businessName: typed });
    setTyped('');
    await load();
  });
  const keep = () => run(async () => {
    await tenantApi.post('/account/business-closure/cancel');
    await load();
  });
  const submit = (fn: () => Promise<void>) => (e: FormEvent) => {
    e.preventDefault();
    void fn();
  };
  const problem = error && <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-[14px] text-danger">{error}</p>;

  return (
    <TextPage title="Delete your GoDevsFlow account" intro="Use this page if you no longer have the app. In the app, open Profile, then Delete account.">
      <section className="rounded-[12px] border border-line p-5 sm:p-6" aria-live="polite">
        {step.at === 'sign-in' && (
          <form className="flex flex-col gap-4" onSubmit={submit(() => signIn())}>
            <h2 className="text-[19px] font-semibold">1. Confirm it is you</h2>
            <p className="text-[15px] text-ink-2">Sign in first. Nothing is deleted at this step.</p>
            <Field label="Email">{(p) => <Input {...p} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
            <Field label="Password">{(p) => <PasswordInput {...p} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
            {step.orgs ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-[14px] font-medium">You have an account in more than one business. Choose one:</legend>
                {step.orgs.map((o) => <Button key={o.slug} disabled={busy} onClick={() => void signIn(o.slug)}>{o.name}</Button>)}
              </fieldset>
            ) : <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!email || !password}>Continue</Button>}
            {problem}
          </form>
        )}

        {step.at === 'confirm' && !step.info.isOwner && (
          <form className="flex flex-col gap-4" onSubmit={submit(remove)}>
            <h2 className="text-[19px] font-semibold">2. Delete your account in {step.info.organizationName}</h2>
            <p className="text-[15px] text-ink-2">Your login is erased now and cannot be restored.</p>
            <Field label="Type DELETE to confirm">{(p) => <Input {...p} autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />}</Field>
            {problem}
            <Button type="submit" variant="danger" size="lg" loading={busy} disabled={typed.trim() !== 'DELETE'}>Delete my account</Button>
          </form>
        )}

        {step.at === 'confirm' && step.info.isOwner && !step.info.closure && (
          <form className="flex flex-col gap-4" onSubmit={submit(close)}>
            <h2 className="text-[19px] font-semibold">2. Close {step.info.organizationName}</h2>
            <p className="text-[15px] text-ink-2">You own this business, so deleting your account closes it for everyone. All its records and every staff login are erased after {step.info.closureDays} days. Until then everything works, and you can change your mind here.</p>
            <p className="text-[15px] text-ink-2">Export any records you must keep by law before then.</p>
            <Field label={`Type the business name to confirm: ${step.info.organizationName}`}>{(p) => <Input {...p} autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />}</Field>
            {problem}
            <Button type="submit" variant="danger" size="lg" loading={busy} disabled={typed.trim() !== step.info.organizationName.trim()}>Close this business</Button>
          </form>
        )}

        {step.at === 'confirm' && step.info.isOwner && step.info.closure && (
          <div className="flex flex-col gap-4">
            <h2 className="text-[19px] font-semibold">{step.info.organizationName} will be erased after {day(step.info.closure.dueAt)}</h2>
            <p className="text-[15px] text-ink-2">Reference {step.info.closure.reference}. Come back to this page before then to keep the business.</p>
            {problem}
            <Button size="lg" loading={busy} onClick={() => void keep()}>Keep the business</Button>
          </div>
        )}

        {step.at === 'deleted' && (
          <div className="flex flex-col gap-2">
            <h2 className="text-[19px] font-semibold">Your account is deleted</h2>
            <p className="text-[15px] text-ink-2">Reference {step.reference}. Keep it in case you have a question. You are signed out everywhere.</p>
          </div>
        )}
      </section>

      <Section title="If you are a member of staff">
        <p>Your name, email, phone number, password, roles, alerts and sign-in history are erased straight away.</p>
        <p>These stay, because they belong to the business you worked for:</p>
        <List items={['bills, stock entries and other records you made, which may show your name', 'the business’s log of changes', 'your staff file, such as attendance and pay, if it keeps one']} />
        <p>Ask the business about those. An account you have in another business is separate.</p>
      </Section>
      <Section title="If you own the business">
        <p>Deleting your account closes the business. After the waiting period we erase all its records, files and staff logins. We keep only our own invoices to the business and payments for them, which tax law requires, and a record that the request was carried out.</p>
      </Section>
      <Section title="Only want to stop paying?">
        <p>Cancelling a subscription does not delete anything. The owner can do that in the web app under Subscription &amp; billing.</p>
      </Section>
      <Section title="Cannot sign in?">
        <p>Ask us to delete your account with the <Link className={LINK} to="/contact">contact form</Link>, giving the email address on your account, or write to <Mail /> from that address. We check that it is you, and reply when it is done.</p>
      </Section>
    </TextPage>
  );
}
