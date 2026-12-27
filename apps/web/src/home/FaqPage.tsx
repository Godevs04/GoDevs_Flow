import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { catalogQuery } from './catalog-query';
import { LINK, TextPage } from './layout';
import { shownPlans, trialDaysOf } from './pricing/catalog';
import { dataQuestions, planQuestions, productQuestions, supportQuestions } from './pricing/content';
import { Questions } from './pricing/PlanFAQ';

/** All questions. The ones about the plans are the same as on the homepage, from the same source. */
export function FaqPage() {
  const catalog = useQuery(catalogQuery).data;
  const groups = [
    ['The product', productQuestions],
    ['Plans, trial and payment', planQuestions(trialDaysOf(catalog), shownPlans(catalog).includes('professional'))],
    ['Your data', dataQuestions],
    ['Help', supportQuestions],
  ] as const;
  const structured = {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: groups.flatMap(([, items]) => items.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } }))),
  };
  return (
    <TextPage title="Questions and answers" intro={<>What people ask before they start. Compare the plans on the <Link className={LINK} to="/#pricing">homepage</Link>.</>}>
      {groups.map(([title, items]) => (
        <section key={title}>
          <h2 className="mb-3 text-[19px] font-semibold">{title}</h2>
          <Questions items={items} />
        </section>
      ))}
      <p className="text-[15px] text-ink-2">Your question is not here? <Link className={LINK} to="/contact">Write to us</Link>.</p>
      <script type="application/ld+json">{JSON.stringify(structured)}</script>
    </TextPage>
  );
}
