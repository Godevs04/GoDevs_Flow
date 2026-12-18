import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowRight, Check } from 'lucide-react';
import { Link } from 'react-router';
import { tenantApi } from '../../lib/api';
import { date, daysUntil, INDUSTRY_LABEL, relative } from '../../lib/format';
import { useCan, useTenant } from '../../lib/session';
import { Badge, ErrorState, Panel, Skeleton } from '../../ui';
import type { AuditEvent, Branch, Organization, Paged, UserRow } from '../types';

interface Step {
  key: string;
  title: string;
  detail: string;
  done: boolean;
  to: string;
  permission: string;
}

/** Setup checklist derived entirely from the organisation's real records. */
function useSetupSteps() {
  const can = useCan();
  const org = useQuery({ queryKey: ['organization'], queryFn: () => tenantApi.get<Organization>('/organization'), enabled: can('core.organization.view') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => tenantApi.get<{ items: Branch[] }>('/branches'), enabled: can('core.branch.view') });
  const users = useQuery({ queryKey: ['users', { page: 1, q: '' }], queryFn: () => tenantApi.get<Paged<UserRow>>('/users', { page: 1 }), enabled: can('core.user.view') });
  const activeModules = useTenant((s) => s.session?.activeModules ?? []);

  const steps: Step[] = [
    {
      key: 'profile', title: 'Complete the business profile', permission: 'core.organization.configure', to: '/app/settings',
      detail: 'Legal name and GSTIN appear on every invoice.',
      done: Boolean(org.data?.legalName && org.data?.gstin),
    },
    {
      key: 'branches', title: 'Review branches and stores', permission: 'core.branch.view', to: '/app/branches',
      detail: 'Each branch keeps its own stock locations and document numbering.',
      done: (branches.data?.items.length ?? 0) > 1 || Boolean(branches.data?.items.some((b) => b.address?.line1)),
    },
    {
      key: 'team', title: 'Add your team', permission: 'core.user.create', to: '/app/users',
      detail: 'Give each person a role and the branches they work at.',
      done: (users.data?.total ?? 0) > 1,
    },
    {
      key: 'modules', title: 'Switch on the modules you need', permission: 'core.module.view', to: '/app/modules',
      detail: 'Only activated modules appear in the menu.',
      done: activeModules.length > 1,
    },
  ].filter((s) => can(s.permission));

  return { steps, loading: org.isLoading || branches.isLoading || users.isLoading, org: org.data };
}

function SetupChecklist() {
  const { steps, loading } = useSetupSteps();
  if (!steps.length) return null;
  const done = steps.filter((s) => s.done).length;
  return (
    <Panel
      flush
      title="Set up your organisation"
      actions={
        <span className="flex items-center gap-2 text-[12px] text-ink-3">
          <span className="tabular">{done}/{steps.length}</span>
          <span className="h-1.5 w-24 overflow-hidden rounded-full bg-sunken">
            <span className="block h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${(done / steps.length) * 100}%` }} />
          </span>
        </span>
      }
    >
      <ol className="divide-y divide-line">
        {steps.map((s, i) => (
          <li key={s.key}>
            <Link to={s.to} className="group flex items-center gap-4 px-4 py-3 hover:bg-canvas">
              <span
                className={clsx(
                  'flex size-6 shrink-0 items-center justify-center rounded-full border text-[12px] font-medium tabular',
                  s.done ? 'border-positive bg-positive text-white' : 'border-line-strong text-ink-3',
                )}
              >
                {loading ? '' : s.done ? <Check className="size-3.5" strokeWidth={2.5} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={clsx('block font-medium', s.done && 'text-ink-3 line-through decoration-ink-3/40')}>{s.title}</span>
                <span className="block text-[13px] text-ink-3">{s.detail}</span>
              </span>
              <ArrowRight className="size-4 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
            </Link>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function RecentActivity() {
  const q = useQuery({ queryKey: ['audit', { home: true }], queryFn: () => tenantApi.get<{ items: AuditEvent[] }>('/audit-logs', { limit: 8 }) });
  return (
    <Panel flush title="Recent activity" actions={<Link to="/app/audit" className="text-[12px] font-medium text-brand hover:underline">Full log</Link>}>
      {q.isLoading ? (
        <div className="space-y-3 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-3 w-full" />)}</div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-ink-3">No activity yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {q.data!.items.map((e) => (
            <li key={e._id} className="flex gap-3 px-4 py-2.5 text-[13px]">
              <span className="w-16 shrink-0 text-ink-3 tabular">{relative(e.at)}</span>
              <span className="min-w-0">
                <span className="font-medium">{e.actorName ?? 'System'}</span> <span className="text-ink-2">{e.summary ?? e.action}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function SubscriptionPanel() {
  const sub = useTenant((s) => s.session?.subscription);
  if (!sub) return null;
  const trialDays = daysUntil(sub.trialEndsAt);
  const tone = sub.standing === 'lapsed' ? 'danger' : sub.standing === 'grace' ? 'warning' : sub.status === 'trialing' ? 'info' : 'positive';
  return (
    <Panel title="Subscription">
      <div className="flex items-baseline justify-between">
        <p className="text-[16px] font-semibold capitalize">{sub.planCode}</p>
        <Badge tone={tone}>{sub.standing === 'lapsed' ? 'Lapsed' : sub.status === 'trialing' ? 'Trial' : sub.status === 'past_due' ? 'Past due' : 'Active'}</Badge>
      </div>
      <p className="mt-1 text-[13px] text-ink-3">
        {sub.status === 'trialing'
          ? trialDays !== null && trialDays >= 0
            ? `Trial ends ${date(sub.trialEndsAt)} (${trialDays} day${trialDays === 1 ? '' : 's'} left)`
            : `Trial ended ${date(sub.trialEndsAt)}`
          : `Current period ends ${date(sub.currentPeriodEnd)}`}
      </p>
    </Panel>
  );
}

export function HomePage() {
  const session = useTenant((s) => s.session)!;
  const can = useCan();
  const firstName = session.user.name.split(' ')[0];
  return (
    <div>
      <div className="pb-5">
        <p className="text-[13px] text-ink-3">{INDUSTRY_LABEL[session.organization.industry] ?? session.organization.industry} · {session.organization.name}</p>
        <h1 className="mt-0.5 text-[20px] font-semibold tracking-[-0.01em]">Good to see you, {firstName}.</h1>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="flex flex-col gap-4">
          <SetupChecklist />
          {session.activeModules.length <= 1 && (
            <div className="rounded-panel border border-dashed border-line-strong px-5 py-4 text-[13px] text-ink-2">
              Billing, inventory, accounts and the other business modules appear here once they are activated for your organisation.
              {can('core.module.view') && (
                <>
                  {' '}
                  <Link to="/app/modules" className="font-medium text-brand hover:underline">See available modules</Link>
                </>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <SubscriptionPanel />
          {can('core.audit.view') && <RecentActivity />}
        </div>
      </div>
    </div>
  );
}
