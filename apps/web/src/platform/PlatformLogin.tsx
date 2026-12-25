import { zodResolver } from '@hookform/resolvers/zod';
import QRCode from 'qrcode';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { type z } from 'zod';
import { platformLoginSchema } from '@godevsflow/shared/schemas';
import { ApiError, platformApi } from '../lib/api';
import { usePlatform, type PlatformUser } from '../lib/session';
import { unanswered } from '../lib/wake';
import { Button, Checkbox, Dialog, Field, Input, PasswordInput } from '../ui';

interface Signed { accessToken: string; user: PlatformUser }
type Step =
  | { at: 'password' }
  | { at: 'code' | 'setup'; challenge: string }
  | { at: 'codes'; signed: Signed; codes: string[] };

const textOf = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const Alert = ({ children }: { children: ReactNode }) => <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-[13px] text-danger">{children}</p>;

/** Staff sign-in: password, then a code from the person's phone. The first time, the phone is set up here. */
export function PlatformLoginPage() {
  const setUser = usePlatform((s) => s.setUser);
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>({ at: 'password' });
  const [notice, setNotice] = useState<string>();
  const enter = (s: Signed) => {
    setUser(s.accessToken, s.user);
    void navigate('/platform-admin', { replace: true });
  };
  const restart = (message?: string) => { setNotice(message); setStep({ at: 'password' }); };
  return (
    <main className="relative flex min-h-screen items-center justify-center bg-rail px-4 py-8">
      <div className="anim-pop relative w-full max-w-[400px] rounded-[12px] bg-solid p-7">
        <img src="/brand/icon-128.png" alt="" width={40} height={40} className="mb-4 size-10" draggable={false} />
        <p className="text-[13px] font-medium text-ink-3">TeamGoDevs · internal</p>
        {step.at === 'password' && <PasswordStep notice={notice} onDone={(r) => setStep({ at: r.mfa, challenge: r.challenge })} />}
        {step.at === 'code' && <CodeStep challenge={step.challenge} onDone={enter} onRestart={restart} />}
        {step.at === 'setup' && <SetupStep challenge={step.challenge} onDone={(signed, codes) => setStep({ at: 'codes', signed, codes })} onRestart={restart} />}
        {step.at === 'codes' && (
          <>
            <h1 className="mt-1 text-[24px] font-semibold">Save your recovery codes</h1>
            <RecoveryCodes codes={step.codes} onDone={() => enter(step.signed)} done="Continue to the console" />
          </>
        )}
      </div>
    </main>
  );
}

type LoginValues = z.input<typeof platformLoginSchema>;

function PasswordStep({ notice, onDone }: { notice?: string; onDone: (r: { mfa: 'code' | 'setup'; challenge: string }) => void }) {
  const { register, handleSubmit, formState, setError } = useForm<LoginValues>({ resolver: zodResolver(platformLoginSchema), defaultValues: { email: '', password: '' } });
  const submit = handleSubmit(async (v) => {
    try {
      onDone(await platformApi.post('/auth/login', v));
    } catch (e) {
      setError('root', { message: textOf(e, 'Sign-in failed') });
    }
  });
  const error = formState.errors.root?.message ?? notice;
  return (
    <form onSubmit={submit} noValidate>
      <h1 className="mt-1 text-[24px] font-semibold">Platform console</h1>
      <p className="mt-1 text-[13px] text-ink-3">Authorised operators only. All actions are audited.</p>
      <div className="mt-6 flex flex-col gap-4">
        <Field label="Email" error={formState.errors.email?.message}>{(p) => <Input {...p} {...register('email')} type="email" autoComplete="username" autoFocus />}</Field>
        <Field label="Password" error={formState.errors.password?.message}>{(p) => <PasswordInput {...p} {...register('password')} autoComplete="current-password" />}</Field>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" variant="primary" size="lg" loading={formState.isSubmitting}>Continue</Button>
      </div>
    </form>
  );
}

/** Runs one code check, and sends the person back to the password when the ten minutes are over. */
function useCodeCheck<T>(send: (code: string) => Promise<T>, onDone: (r: T) => void, onRestart: (message: string) => void) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (e: { preventDefault: () => void }) => {
    e.preventDefault();
    if (busy || !code.trim()) return;
    setBusy(true);
    setError(undefined);
    try {
      // A request that got lost is sent once more, after the server has answered again. The server accepts each code only once.
      onDone(await send(code.trim()).catch((x: unknown) => {
        if (!(x instanceof ApiError) || x.status !== 0) throw x;
        unanswered();
        return send(code.trim());
      }));
    } catch (x) {
      if (x instanceof ApiError && (x.details as { restart?: boolean } | undefined)?.restart) return onRestart(x.message);
      setCode('');
      setError(textOf(x, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  return { code, setCode, error, setError, busy, submit };
}

const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);
function CodeInput({ value, onChange, autoFocus = true }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <Field label="6-digit code">{(p) => (
      <Input {...p} inputMode="numeric" autoComplete="one-time-code" autoFocus={autoFocus} className="tabular tracking-[0.3em]" value={value} onChange={(e) => onChange(digits(e.target.value))} />
    )}</Field>
  );
}

function CodeStep({ challenge, onDone, onRestart }: { challenge: string; onDone: (s: Signed) => void; onRestart: (message?: string) => void }) {
  const [recovery, setRecovery] = useState(false);
  const c = useCodeCheck((code) => platformApi.post<Signed>('/auth/mfa/verify', { challenge, code }), onDone, onRestart);
  return (
    <form onSubmit={c.submit}>
      <h1 className="mt-1 text-[24px] font-semibold">Two-step sign-in</h1>
      <p className="mt-1 text-[13px] text-ink-3">{recovery ? 'Enter one of the recovery codes you saved. Each works once.' : 'Enter the code your authenticator app shows for GoDevsFlow staff.'}</p>
      <div className="mt-6 flex flex-col gap-4">
        {recovery
          ? <Field label="Recovery code">{(p) => <Input {...p} key="recovery" autoFocus autoComplete="off" maxLength={14} className="font-mono" value={c.code} onChange={(e) => c.setCode(e.target.value)} placeholder="ABCDE-FGHJK" />}</Field>
          : <CodeInput value={c.code} onChange={c.setCode} />}
        {c.error && <Alert>{c.error}</Alert>}
        <Button type="submit" variant="primary" size="lg" loading={c.busy} disabled={c.code.length < 6}>Sign in</Button>
        <div className="flex justify-between text-[13px]">
          <button type="button" className="font-medium text-brand hover:underline" onClick={() => { setRecovery(!recovery); c.setCode(''); c.setError(undefined); }}>{recovery ? 'Use the authenticator app' : 'Use a recovery code'}</button>
          <button type="button" className="text-ink-3 hover:underline" onClick={() => onRestart()}>Start again</button>
        </div>
      </div>
    </form>
  );
}

function SetupStep({ challenge, onDone, onRestart }: { challenge: string; onDone: (s: Signed, codes: string[]) => void; onRestart: (message?: string) => void }) {
  const [key, setKey] = useState<{ secret: string; qr: string }>();
  const [failed, setFailed] = useState<string>();
  const asked = useRef(false);
  useEffect(() => {
    // Once only: every request makes a new key, and the last one the server handled is the one that counts.
    if (asked.current) return;
    asked.current = true;
    platformApi.post<{ secret: string; otpauthUrl: string }>('/auth/mfa/setup', { challenge })
      .then(async (r) => ({ secret: r.secret, qr: await QRCode.toDataURL(r.otpauthUrl, { margin: 1, width: 360 }) }))
      .then(setKey, (e: unknown) => setFailed(textOf(e, 'The set-up did not load.')));
  }, [challenge]);
  const c = useCodeCheck((code) => platformApi.post<Signed & { recoveryCodes: string[] }>('/auth/mfa/enable', { challenge, code }), ({ recoveryCodes, ...s }) => onDone(s, recoveryCodes), onRestart);
  return (
    <form onSubmit={c.submit}>
      <h1 className="mt-1 text-[24px] font-semibold">Set up two-step sign-in</h1>
      <p className="mt-1 text-[13px] text-ink-3">Every staff account needs it. Scan this with an authenticator app such as Google Authenticator, then enter the code it shows.</p>
      <div className="mt-5 flex flex-col gap-4">
        {failed ? <Alert>{failed}</Alert> : (
          <>
            {key ? <img src={key.qr} alt="QR code for your authenticator app" width={180} height={180} className="mx-auto size-[180px] rounded-control border border-line" /> : <div className="mx-auto size-[180px] animate-pulse rounded-control bg-sunken" />}
            {key && <p className="text-center text-[12.5px] text-ink-3">Cannot scan? Type this key:<br /><span className="font-mono break-all text-ink select-all" data-testid="mfa-key">{key.secret.match(/.{1,4}/g)!.join(' ')}</span></p>}
            <CodeInput value={c.code} onChange={c.setCode} autoFocus={false} />
          </>
        )}
        {c.error && <Alert>{c.error}</Alert>}
        <Button type="submit" variant="primary" size="lg" loading={c.busy} disabled={!key || c.code.length < 6}>Turn on and sign in</Button>
        <button type="button" className="text-[13px] text-ink-3 hover:underline" onClick={() => onRestart()}>Start again</button>
      </div>
    </form>
  );
}

function RecoveryCodes({ codes, done, onDone }: { codes: string[]; done: string; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <p className="mt-1 text-[13px] text-ink-3">If you lose your phone, one of these signs you in. Each works once, and they are shown only now. Keep them in a password manager or on paper.</p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-control border border-line bg-canvas p-4 font-mono text-[13.5px]" aria-label="Recovery codes">{codes.map((x) => <li key={x}>{x}</li>)}</ul>
      <Button onClick={() => void navigator.clipboard?.writeText(codes.join('\n'))}>Copy all</Button>
      <Checkbox checked={saved} onChange={(e) => setSaved(e.target.checked)} label="I have saved these codes" />
      <Button variant="primary" size="lg" disabled={!saved} onClick={onDone}>{done}</Button>
    </div>
  );
}

/** Replaces the recovery codes of the signed-in person. */
export function SecurityDialog({ onClose }: { onClose: () => void }) {
  const [codes, setCodes] = useState<string[]>();
  const c = useCodeCheck((code) => platformApi.post<{ recoveryCodes: string[] }>('/security/recovery-codes', { code }), (r) => setCodes(r.recoveryCodes), () => onClose());
  return (
    <Dialog open onClose={onClose} title={codes ? 'Your new recovery codes' : 'Two-step sign-in is on'}
      footer={codes ? undefined : <><Button onClick={onClose}>Close</Button><Button variant="primary" loading={c.busy} disabled={c.code.length < 6} onClick={(e) => void c.submit(e)}>Make new recovery codes</Button></>}>
      {codes ? <RecoveryCodes codes={codes} done="Done" onDone={onClose} /> : (
        <form onSubmit={c.submit} className="flex flex-col gap-4">
          <p className="text-[13px]">Running out of recovery codes, or someone may have seen them? Enter a code from your authenticator app to replace them. The old ones stop working.</p>
          <CodeInput value={c.code} onChange={c.setCode} />
          {c.error && <Alert>{c.error}</Alert>}
        </form>
      )}
    </Dialog>
  );
}
