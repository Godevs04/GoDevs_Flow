import clsx from 'clsx';
import { Link } from 'react-router';
import type { Offer } from './catalog';
import { SUPPORT_EMAIL } from '@godevsflow/shared/site';
import { PLANS, TEXT, type PlanId } from './content';
import { buttonClass, mailTo } from './parts';

/**
 * The one button of a plan. Registration is offered only for a plan that is on sale and in the published
 * catalogue; in every other case the button starts an email instead of a sign-up that would fail. `small` leaves out the notes.
 */
export function PlanAction({ id, offer, tone, small = false }: { id: PlanId; offer: Offer; tone: 'solid' | 'outline' | 'onDark'; small?: boolean }) {
  const plan = PLANS[id];
  const cls = `${buttonClass(tone, small)} w-full`;
  const quiet = clsx('mt-2 text-[12.5px] leading-[17px]', tone !== 'onDark' && 'text-ink-3');

  if (plan.sale !== 'trial') {
    return (
      <>
        <a href={mailTo(plan.subject)} className={cls}>{plan.action}</a>
        {/* Not everyone has a mail program that opens from a link. */}
        {!small && <p className={clsx(quiet, tone === 'onDark' && 'text-white/75')}>{SUPPORT_EMAIL}</p>}
      </>
    );
  }
  if (offer.state === 'loading') {
    // As high as the button with its note, so that nothing moves when the catalogue arrives.
    return <div className={small ? undefined : 'pb-[25px]'} aria-hidden><div className="skeleton h-[44px] rounded-control" /></div>;
  }
  if (offer.state === 'open') {
    return (
      <>
        <Link to={`/register?plan=${offer.plan.code}`} aria-label={`${plan.action} of ${plan.name}`} className={cls}>{plan.action}</Link>
        {!small && <p className={quiet}>{TEXT.trialNote(offer.plan.trialDays)}</p>}
      </>
    );
  }
  return (
    <>
      <a href={mailTo(plan.subject)} className={`${buttonClass('outline', small)} w-full`}>Ask about {plan.name}</a>
      {!small && <p className={quiet}>{offer.state === 'failed' ? TEXT.failedNote : TEXT.closedNote}</p>}
    </>
  );
}
