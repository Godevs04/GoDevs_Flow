import { useEffect, useRef, useState } from 'react';
import { useForm, type Path } from 'react-hook-form';
import { Link } from 'react-router';
import { ApiError, isUncertain, request } from '../lib/api';
import { Button, Field, Input, Select } from '../ui';
import { LINK, Mail } from './layout';

type Kind = 'general' | 'enterprise';
interface Values { kind: Kind; name: string; business: string; email: string; phone: string; message: string; website: string }

const FIELDS: readonly Path<Values>[] = ['kind', 'name', 'business', 'email', 'phone', 'message'];
const needed = (what: string) => ({ validate: (v: string) => v.trim() !== '' || what });

/** Sends an enquiry to TeamGoDevs. Whatever goes wrong, what was typed stays in the form. */
export function EnquiryForm({ kind, start }: { kind: Kind; start: string }) {
  const { register, handleSubmit, watch, setError, setFocus, reset, getValues, formState: { errors, isSubmitting } } = useForm<Values>({
    defaultValues: { kind, name: '', business: '', email: '', phone: '', message: start, website: '' },
  });
  const [sent, setSent] = useState<{ reference: string; email: string }>();
  const done = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (sent) done.current?.focus(); }, [sent]);
  const enterprise = watch('kind') === 'enterprise';

  const send = handleSubmit(async (v) => {
    const filled = (s: string) => s.trim() || undefined;
    try {
      const { reference } = await request<{ reference: string }>('tenant', '/public/enquiries', {
        method: 'POST', timeoutMs: 20_000,
        body: { kind: v.kind, name: v.name.trim(), business: filled(v.business), email: v.email.trim(), phone: filled(v.phone), message: v.message.trim(), website: v.website },
      });
      setSent({ reference, email: v.email.trim() });
    } catch (e) {
      const known = Object.entries(e instanceof ApiError ? (e.details?.fields ?? {}) : {}).filter(([k]) => (FIELDS as string[]).includes(k));
      known.forEach(([k, message]) => setError(k as Path<Values>, { type: 'server', message }));
      if (known.length) return setFocus(known[0]![0] as Path<Values>);
      setError('root', {
        message: !(e instanceof ApiError) || isUncertain(e)
          ? 'We got no answer, so we do not know whether your enquiry arrived. Your text is still here. Please try again in a moment.'
          : `Your enquiry was not sent. ${e.message}`,
      });
    }
  });

  if (sent) {
    return (
      <section className="rounded-[12px] border border-line bg-brand-soft p-5 sm:p-6">
        <h2 ref={done} tabIndex={-1} className="text-[19px] font-semibold outline-none">We have your enquiry</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-2">Your reference is <b className="font-mono text-ink">{sent.reference}</b>. Please keep it. We will answer to {sent.email}.</p>
        <Button className="mt-4" onClick={() => { reset({ ...getValues(), message: '' }); setSent(undefined); }}>Send another enquiry</Button>
      </section>
    );
  }
  return (
    <form onSubmit={send} noValidate aria-label="Enquiry" className="flex flex-col gap-4 rounded-[12px] border border-line p-5 sm:p-6">
      <Field label="What is it about?" error={errors.kind?.message}>
        {(p) => <Select {...p} {...register('kind')}><option value="general">A question or a problem</option><option value="enterprise">An Enterprise agreement</option></Select>}
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Your name" error={errors.name?.message}>{(p) => <Input {...p} {...register('name', needed('Enter your name'))} required autoComplete="name" />}</Field>
        <Field label="Business name" optional error={errors.business?.message}>{(p) => <Input {...p} {...register('business')} autoComplete="organization" />}</Field>
        <Field label="Email" error={errors.email?.message}>
          {(p) => <Input {...p} {...register('email', { validate: (v) => /^\S+@\S+\.\S+$/.test(v.trim()) || 'Enter your email address, so that we can answer' })} required type="email" autoComplete="email" />}
        </Field>
        <Field label="Phone number" optional error={errors.phone?.message}>{(p) => <Input {...p} {...register('phone')} type="tel" autoComplete="tel" />}</Field>
      </div>
      <Field label="Your message" error={errors.message?.message} hint={enterprise ? 'Helpful: how many people and branches you have, which systems you use today, and what should work together. No passwords, please.' : 'Never send your password. We will not ask for it.'}>
        {({ invalid, ...p }) => (
          <textarea {...p} {...register('message', needed('Write your message'))} required rows={6} aria-invalid={invalid || undefined}
            className={`w-full rounded-control border bg-solid px-3 py-2 text-ink focus:border-brand focus:ring-3 focus:ring-brand/20 focus:outline-none ${invalid ? 'border-danger' : 'border-line-strong'}`} />
        )}
      </Field>
      {/* For robots, which fill in every field. People neither see nor reach it. */}
      <div aria-hidden className="absolute -left-[9999px] size-px overflow-hidden"><label>Leave this empty<input {...register('website')} tabIndex={-1} autoComplete="off" /></label></div>
      {errors.root && <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-[14px] text-danger">{errors.root.message} You can also write to <Mail />.</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" variant="primary" size="lg" loading={isSubmitting}>{isSubmitting ? 'Sending…' : 'Send enquiry'}</Button>
        <p className="text-[13px] text-ink-3">We use this only to answer you. <Link className={LINK} to="/privacy">Privacy policy</Link></p>
      </div>
    </form>
  );
}
