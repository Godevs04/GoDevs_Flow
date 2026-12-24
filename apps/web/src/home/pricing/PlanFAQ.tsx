import { ChevronDown } from 'lucide-react';
import { SUPPORT_EMAIL } from '@godevsflow/shared/site';
import { faq, TEXT } from './content';
import { mailTo, SectionHead } from './parts';

export function PlanFAQ({ trialDays }: { trialDays?: number }) {
  return (
    <section className="mx-auto max-w-[880px] px-6 py-20">
      <SectionHead id="faq" eyebrow={TEXT.faqEyebrow} title={TEXT.faqTitle} />
      <div className="mt-8 divide-y divide-line rounded-[12px] border border-line bg-white">
        {faq(trialDays).map(({ q, a }) => (
          <details key={q} className="group">
            <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-4 rounded-[12px] px-6 py-4 text-[16px] font-medium transition-colors hover:text-brand [&::-webkit-details-marker]:hidden">
              {q} <ChevronDown aria-hidden className="size-4 shrink-0 text-ink-3 transition-transform duration-200 group-open:rotate-180" />
            </summary>
            <p className="px-6 pb-5 text-[14.5px] leading-relaxed text-ink-2">{a}</p>
          </details>
        ))}
      </div>
      <p className="mt-2 text-[14.5px] text-ink-2">{TEXT.faqMore} <a href={mailTo(TEXT.finalSubject)} className="inline-block py-[13px] font-semibold text-brand underline underline-offset-4 hover:text-brand-strong">Write to {SUPPORT_EMAIL}</a></p>
    </section>
  );
}
