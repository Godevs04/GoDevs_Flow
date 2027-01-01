import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { GST_SCHEMES } from '@godevsflow/shared/billing';
import { useForm, useWatch } from 'react-hook-form';
import { Link } from 'react-router';
import { type z } from 'zod';
import { organizationUpdateSchema } from '@godevsflow/shared/schemas';
import { refresh, tenantApi } from '../../lib/api';
import { applyServerErrors, cleared } from '../../lib/forms';
import { date, INDUSTRY_LABEL } from '../../lib/format';
import { useCan, useIsOwner, useTenant } from '../../lib/session';
import { Button, ErrorState, Field, Input, Meta, PageHeader, Panel, Select, Skeleton, toast } from '../../ui';
import type { Organization } from '../types';
import { SetupDialog } from './IndustryPage';
import { BillingSettingsPanel, LogoPanel } from './settings-billing';
import { GstinChangeFields, GstinHistoryPanel, SCHEME, useGstinChange } from './gstin-change';
import { SetupAnswersPanel } from './setup-answers';
import { TradeSettingsPanel } from './settings-trade';
import { NumberingPanel } from './settings-numbering';

type FormValues = z.input<typeof organizationUpdateSchema>;
const TIMEZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC'];

export function SettingsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const isOwner = useIsOwner();
  const hasApi = useTenant((s) => s.session?.entitlements?.switches.some((f) => f === 'api.public_access' || f === 'api.webhooks') ?? false);
  const [reviewing, setReviewing] = useState(false);
  const editable = can('core.organization.configure');
  const org = useQuery({ queryKey: ['organization'], queryFn: () => tenantApi.get<Organization>('/organization') });
  const { register, handleSubmit, formState, reset, setError, control } = useForm<FormValues>({ resolver: zodResolver(organizationUpdateSchema) });
  useEffect(() => {
    if (org.data) {
      const o = org.data;
      reset({
        name: o.name, legalName: o.legalName ?? '', gstin: o.gstin ?? '', gstScheme: o.gstScheme, pan: o.pan ?? '', phone: o.phone ?? '', email: o.email ?? '', timezone: o.timezone,
        address: { line1: o.address?.line1 ?? '', line2: o.address?.line2 ?? '', city: o.address?.city ?? '', state: o.address?.state ?? '', postalCode: o.address?.postalCode ?? '' },
      });
    }
  }, [org.data, reset]);

  const scheme = useWatch({ control, name: 'gstScheme' });
  const change = useGstinChange(org.data, { gstin: useWatch({ control, name: 'gstin' }), gstScheme: scheme });
  const save = handleSubmit(async (v) => {
    try {
      const updated = await tenantApi.patch<Organization>('/organization', { ...v, ...cleared(v, ['legalName', 'gstin', 'pan', 'phone', 'email']), ...change.sent });
      qc.setQueryData(['organization'], updated);
      change.clear();
      void qc.invalidateQueries({ queryKey: ['organization', 'gst-registrations'] });
      await refresh('tenant');
      reset(v);
      toast.success('Organisation profile saved');
    } catch (e) {
      applyServerErrors(e, setError, { gstinFrom: 'gstin', compositionConfirmed: 'gstScheme' });
    }
  });

  if (org.isError) return <><PageHeader title="Organisation" /><Panel><ErrorState error={org.error} onRetry={() => org.refetch()} /></Panel></>;
  const e = formState.errors;
  return (
    <div>
      <PageHeader title="Organisation" description="These details print on invoices and statutory documents." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <form onSubmit={save} noValidate>
          <fieldset disabled={!editable || org.isLoading} className="flex flex-col gap-4">
            <Panel title="Identity">
              {org.isLoading ? <Skeleton className="h-24 w-full" /> : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Trading name" error={e.name?.message}>{(p) => <Input {...p} {...register('name')} />}</Field>
                  <Field label="Legal name" optional error={e.legalName?.message} hint="As registered for GST">{(p) => <Input {...p} {...register('legalName')} />}</Field>
                  <Field label="GSTIN" optional error={e.gstin?.message} hint="Without a GSTIN your bills carry no GST and are headed “Invoice”.">{(p) => <Input {...p} {...register('gstin')} className="font-mono uppercase" maxLength={15} />}</Field>
                  <Field label="PAN" optional error={e.pan?.message}>{(p) => <Input {...p} {...register('pan')} className="font-mono uppercase" maxLength={10} />}</Field>
                  {(change.now || org.data?.gstScheme !== 'regular') && (
                    <Field label="GST scheme" className="sm:col-span-2" error={e.gstScheme?.message} hint={SCHEME[scheme ?? 'regular'].about}>
                      {(p) => <Select {...p} {...register('gstScheme')}>{GST_SCHEMES.map((x) => <option key={x} value={x}>{SCHEME[x].label}</option>)}</Select>}
                    </Field>
                  )}
                  {org.data && <div className="empty:hidden sm:col-span-2"><GstinChangeFields change={change} /></div>}
                </div>
              )}
            </Panel>
            <Panel title="Contact & address">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Phone" optional error={e.phone?.message}>{(p) => <Input {...p} {...register('phone')} type="tel" />}</Field>
                <Field label="Email" optional error={e.email?.message}>{(p) => <Input {...p} {...register('email')} type="email" />}</Field>
                <Field label="Address line 1" optional error={e.address?.line1?.message} className="sm:col-span-2">{(p) => <Input {...p} {...register('address.line1')} />}</Field>
                <Field label="Address line 2" optional className="sm:col-span-2">{(p) => <Input {...p} {...register('address.line2')} />}</Field>
                <Field label="City" optional>{(p) => <Input {...p} {...register('address.city')} />}</Field>
                <Field label="State" optional>{(p) => <Input {...p} {...register('address.state')} />}</Field>
                <Field label="PIN code" optional>{(p) => <Input {...p} {...register('address.postalCode')} inputMode="numeric" maxLength={6} />}</Field>
                <Field label="Time zone">
                  {(p) => <Select {...p} {...register('timezone')}>{TIMEZONES.map((t) => <option key={t}>{t}</option>)}</Select>}
                </Field>
              </div>
            </Panel>
            {editable && (
              <div className="flex justify-end gap-2">
                <Button disabled={!formState.isDirty} onClick={() => org.data && reset()}>Discard changes</Button>
                <Button type="submit" variant="primary" disabled={!formState.isDirty} loading={formState.isSubmitting}>Save profile</Button>
              </div>
            )}
          </fieldset>
        </form>
        <div className="flex flex-col gap-4 self-start">
        <LogoPanel />
        <Panel title="Account">
          {org.data ? (
            <Meta
              items={[
                ['Industry', INDUSTRY_LABEL[org.data.industry] ?? org.data.industry],
                ['Currency', org.data.currency],
                ['Workspace ID', <span className="font-mono text-[12px]">{org.data.slug}</span>],
                ['Created', date(org.data.createdAt)],
              ]}
            />
          ) : <Skeleton className="h-20 w-full" />}
          <div className="mt-3 flex flex-wrap gap-2">
            {isOwner && <Link to="/app/settings/industry" className="inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-[13px] font-medium hover:bg-sunken">Change industry</Link>}
            {/* Shown only to businesses that have it: it is not on sale yet. */}
            {isOwner && hasApi && <Link to="/app/settings/integrations" className="inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-[13px] font-medium hover:bg-sunken">API and webhooks</Link>}
            {can('core.module.configure') && <Button size="sm" onClick={() => setReviewing(true)}>Review setup</Button>}
          </div>
          {can('accounting.opening.manage') && <p className="mt-3 text-[13px] text-ink-3">Coming from another program? <Link to="/app/settings/moving-in" className="font-medium text-brand hover:underline">Moving in</Link> brings your customers, unpaid bills and balances.</p>}
          {reviewing && <SetupDialog onClose={() => setReviewing(false)} />}
        </Panel>
        </div>
      </div>
      <GstinHistoryPanel />
      <SetupAnswersPanel />
      <BillingSettingsPanel />
      <TradeSettingsPanel />
      <NumberingPanel />
    </div>
  );
}
