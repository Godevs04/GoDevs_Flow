import { FileText, Mail as MailIcon, MessageCircle, Phone, Ticket, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { LINK, List, Section, TextPage } from './layout';
import type { SupportChannelId } from '@godevsflow/shared/support';
import { closedOn, openingHours, useSupport, zoneName } from './support';

/** Shows only what is switched on. No answer times, because none are promised. */
export function SupportPage() {
  const { data, isLoading } = useSupport();
  const on = (c: SupportChannelId) => !!data?.channels.includes(c);
  const anyOn = !!data?.channels.length;
  const hours = anyOn ? openingHours(data.hours) : [];
  const closed = (data?.holidays ?? []).slice(0, 6);
  return (
    <TextPage title="Support" intro="How to get help with GoDevsFlow.">
      <Section title="Ways to reach us">
        <ul aria-busy={isLoading} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Way icon={FileText} title="Enquiry form">For any question, also before you are a customer. You get a reference number. <Link className={LINK} to="/contact">Open the form</Link></Way>
          {on('email') && data?.email && <Way icon={MailIcon} title="Email">Write to <a className={`${LINK} [overflow-wrap:anywhere]`} href={`mailto:${data.email}`}>{data.email}</a>.</Way>}
          {on('ticket') && <Way icon={Ticket} title="Support ticket">Sign in and open a ticket inside the app. Question and answers stay together there.</Way>}
          {on('chat') && <Way icon={MessageCircle} title="Chat">Sign in and write to us in the chat inside the app.</Way>}
          {on('phone') && <Way icon={Phone} title="Phone call">Sign in and ask for a call inside the app. We call you at the agreed time.</Way>}
        </ul>
        {/* As high as the usual answer, so that nothing moves when it arrives. */}
        <div aria-live="polite" className={anyOn ? undefined : 'min-h-[78px] sm:min-h-[26px]'}>
          {isLoading ? <p>We are checking which other ways are open…</p> : !anyOn && (
            <p>{data ? 'Other ways to reach us are being prepared. Until they open, please use the form.' : 'We could not check just now which other ways are open. The form is the surest way to reach us.'}</p>
          )}
        </div>
      </Section>
      {hours.length > 0 && (
        <Section title="Support hours">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
            {hours.map((h) => <div key={h.days} className="contents"><dt>{h.days}</dt><dd className="font-medium text-ink">{h.times}</dd></div>)}
          </dl>
          <p className="text-[13.5px] text-ink-3">All times are {zoneName(data!.timezone)}.{closed.length > 0 && ` Closed on ${closed.map(closedOn).join(', ')}.`}</p>
        </Section>
      )}
      <Section title="So that we can help faster">
        <List items={['Your business name and the email you sign in with.', 'What you were doing, and what happened.', 'The request id, if an error message showed one.']} />
        <p>Never send your password. We will not ask for it.</p>
      </Section>
      <Section title="You cannot sign in">
        <p>Forgot your password? <Link className={LINK} to="/forgot-password">Ask for a link</Link> to choose a new one.</p>
        <p>The owner or administrator of your business can check that your account is active, and add you again if needed. If you are the owner, <Link className={LINK} to="/contact">write to us</Link> and give the email you registered with.</p>
      </Section>
      <Section title="When we need to look at your records">
        <p>Our support staff can open them only after the owner allows it in the app, for a limited time, and only to look. The owner can end it at any time.</p>
      </Section>
    </TextPage>
  );
}

function Way({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3 rounded-[12px] border border-line bg-white p-4">
      <span className="flex size-[36px] shrink-0 items-center justify-center rounded-[10px] bg-brand-soft text-brand"><Icon className="size-[18px]" aria-hidden /></span>
      <div className="min-w-0 text-[14.5px] leading-[21px]"><h3 className="text-[15.5px] font-semibold text-ink">{title}</h3><p className="mt-0.5">{children}</p></div>
    </li>
  );
}
