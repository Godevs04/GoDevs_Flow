import { Link, useSearchParams } from 'react-router';
import { EnquiryForm } from './EnquiryForm';
import { LINK, Mail, Section, TextPage } from './layout';
import { PLANS } from './pricing/content';

/** `?about=enterprise` (or a plan's name) comes from the plans on the homepage. */
export function ContactPage() {
  const about = useSearchParams()[0].get('about');
  const plan = about === 'starter' || about === 'growth' || about === 'professional' ? PLANS[about].name : null;
  return (
    <TextPage title="Contact" intro="Ask a question, report a problem or tell us what an Enterprise agreement should cover.">
      <EnquiryForm kind={about === 'enterprise' ? 'enterprise' : 'general'} start={plan ? `My question is about ${plan}: ` : ''} />
      <Section title="By email">
        <p>If you prefer to write an email: <Mail /></p>
      </Section>
      <Section title="Already a customer?">
        <p><Link className={LINK} to="/support">Support</Link> shows the other ways to reach us and what to do when you cannot sign in.</p>
      </Section>
      <Section title="Reporting a security problem">
        <p>Use the form and begin your message with “Security”. Please do not include other people’s data.</p>
      </Section>
    </TextPage>
  );
}
