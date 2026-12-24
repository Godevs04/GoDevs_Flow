import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { TEXT } from './content';
import { buttonClass, mailTo } from './parts';

export function FinalCta({ trialDays }: { trialDays?: number }) {
  return (
    <section className="mx-auto max-w-[1200px] px-6 pb-24">
      <div className="glass-dark on-rail rounded-[12px] px-6 py-14 text-center text-white sm:px-16">
        <h2 className="mx-auto max-w-[640px] text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] sm:text-[38px]">{TEXT.finalTitle}</h2>
        <p className="mx-auto mt-3 max-w-[520px] text-[16px] text-balance text-white/75">{TEXT.finalText}</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Link to="/register" className={buttonClass('onDark')}>{TEXT.finalPrimary(trialDays)} <ArrowRight className="size-4" aria-hidden /></Link>
          <a href={mailTo(TEXT.finalSubject)} className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-white/30 px-5 text-[14.5px] font-semibold transition-colors hover:bg-white/10">{TEXT.finalSecondary}</a>
        </div>
        <p className="mt-6 text-[14px] text-white/75">Already with us? <Link to="/login" className="inline-flex min-h-[24px] items-center font-semibold text-white underline underline-offset-4 hover:text-brand-mint">Sign in</Link></p>
      </div>
    </section>
  );
}
