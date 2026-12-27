import { ArrowRight, ChevronDown } from 'lucide-react';
import { Link } from 'react-router';
import { planQuestions, TEXT, type Question } from './content';
import { SectionHead } from './parts';

/** Questions that open on a click. */
export function Questions({ items }: { items: readonly Question[] }) {
  return (
    <div className="divide-y divide-line rounded-[12px] border border-line bg-white">
      {items.map(({ q, a }) => (
        <details key={q} className="group">
          <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-4 rounded-[12px] px-6 py-4 text-[16px] font-medium transition-colors hover:text-brand [&::-webkit-details-marker]:hidden">
            {q} <ChevronDown aria-hidden className="size-4 shrink-0 text-ink-3 transition-transform duration-200 group-open:rotate-180" />
          </summary>
          <p className="px-6 pb-5 text-[14.5px] leading-relaxed text-ink-2">{a}</p>
        </details>
      ))}
    </div>
  );
}

const LINK = 'inline-flex items-center gap-1.5 py-[13px] font-semibold text-brand underline underline-offset-4 hover:text-brand-strong';

export function PlanFAQ({ trialDays, professional }: { trialDays?: number; professional?: boolean }) {
  return (
    <section className="mx-auto max-w-[880px] px-6 py-20">
      <SectionHead id="faq" eyebrow={TEXT.faqEyebrow} title={TEXT.faqTitle} />
      <div className="mt-8"><Questions items={planQuestions(trialDays, professional)} /></div>
      <p className="mt-2 flex flex-wrap items-center gap-x-6 text-[14.5px] text-ink-2">
        <Link to="/faq" className={LINK}>{TEXT.faqAll} <ArrowRight className="size-4" aria-hidden /></Link>
        <span>{TEXT.faqMore} <Link to="/contact" className={LINK}>{TEXT.faqWrite}</Link></span>
      </p>
    </section>
  );
}
