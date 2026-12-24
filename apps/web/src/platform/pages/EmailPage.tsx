import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { platformApi } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { Badge, Button, EmptyState, ErrorState, PageHeader, Panel, Skeleton, StatTile, Table, Td, Th, toast } from '../../ui';
import { Notice } from './HelpdeskPages';

type Status = 'queued' | 'sent' | 'failed' | 'refused';
interface MailReport {
  configured: boolean;
  service: string;
  dailyLimit: number | null;
  lastDay: { own: number; alerts: number };
  week: Record<Status, number>;
  latest: { id: string; template: string; status: Status; attempts: number; failure: string | null; detail: string | null; createdAt: string }[];
}

const STATUS: Record<Status, { label: string; tone: 'neutral' | 'positive' | 'warning' | 'danger' }> = {
  queued: { label: 'Waiting', tone: 'neutral' },
  sent: { label: 'Handed over', tone: 'positive' },
  failed: { label: 'Failed', tone: 'danger' },
  refused: { label: 'Refused', tone: 'warning' },
};
/** What went wrong, and what to do about it. */
const FAILURE: Record<string, string> = {
  address: 'The address does not exist',
  refused: 'The mail service refused the message',
  login: 'The mail service refused our key, or this server’s IP address',
  sender: 'The sender’s domain is not confirmed at the mail service',
  limit: 'The mail allowance is used up',
  busy: 'The mail service was too busy',
  timeout: 'The mail service did not answer in time',
  unreachable: 'The mail service could not be reached',
  held_back: 'Too many of this kind today, so it was held back',
  lost: 'The server stopped before it was sent',
};
const count = (n: number) => n.toLocaleString('en-IN');
const SERVICE: Record<string, string> = { brevo: 'Brevo', smtp: 'SMTP server' };
const nameOf = (template: string) => { const s = template.replaceAll('_', ' '); return s[0]!.toUpperCase() + s.slice(1); };

export function EmailPage() {
  const qc = useQueryClient();
  const report = useQuery({ queryKey: ['p', 'email'], queryFn: () => platformApi.get<MailReport>('/email'), refetchInterval: 15_000 });
  const test = useMutation({
    mutationFn: () => platformApi.post<{ to: string }>('/email/test', {}),
    onSuccess: ({ to }) => {
      toast.success(`Test email to ${to} is on its way`);
      setTimeout(() => void qc.invalidateQueries({ queryKey: ['p', 'email'] }), 2_000);
    },
    onError: (e) => toast.error(e),
  });
  const r = report.data;
  return (
    <div>
      <PageHeader
        title="Email"
        description="What GoDevsFlow itself sends: sign-in links, trial and payment messages, answers from support."
        actions={<Button icon={<Send />} loading={test.isPending} disabled={!r?.configured} onClick={() => test.mutate()}>Send me a test</Button>}
      />
      {report.isLoading ? <Skeleton className="h-80 w-full" /> : !r ? <Panel><ErrorState error={report.error} onRetry={() => report.refetch()} /></Panel> : (
        <>
          {!r.configured && <Notice>This server has no mail account yet, so no email is sent. New passwords by email do not work until it is set up.</Notice>}
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label="Last 24 hours" value={count(r.lastDay.own + r.lastDay.alerts)} sub={r.dailyLimit ? `of ${count(r.dailyLimit)} a day; ${count(r.lastDay.alerts)} are alerts of businesses` : `${count(r.lastDay.alerts)} are alerts of businesses`} />
            <StatTile label="Handed over" value={count(r.week.sent)} sub="last 7 days" />
            <StatTile label="Failed" value={count(r.week.failed)} sub="last 7 days" />
            <StatTile label="Refused" value={count(r.week.refused)} sub="last 7 days" />
          </div>
          {r.configured && <p className="mb-3 text-[13px] text-ink-2">Sent through {SERVICE[r.service] ?? r.service}. &ldquo;Handed over&rdquo; means that the mail service took it. Whether it arrived is shown there.</p>}
          <Panel flush title="Latest">
            {r.latest.length === 0 ? <EmptyState title="No emails in the last 7 days" /> : (
              <Table>
                <thead><tr><Th>Time</Th><Th>Message</Th><Th>Result</Th><Th align="right">Tries</Th><Th>Reason</Th></tr></thead>
                <tbody>
                  {r.latest.map((m) => (
                    <tr key={m.id}>
                      <Td className="whitespace-nowrap">{dateTime(m.createdAt)}</Td>
                      <Td>{nameOf(m.template)}</Td>
                      <Td><Badge tone={STATUS[m.status].tone}>{STATUS[m.status].label}</Badge></Td>
                      <Td align="right">{count(m.attempts)}</Td>
                      <Td className="text-ink-2">{m.failure ? <>{FAILURE[m.failure] ?? 'Unknown'}{m.detail && <span className="block text-[12px] text-ink-3">{m.detail}</span>}</> : '–'}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
