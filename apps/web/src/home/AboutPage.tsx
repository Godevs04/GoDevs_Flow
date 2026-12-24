import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { LINK, List, Section, TextPage } from './layout';
import { APP_IN_STORES, ONLINE_PAYMENTS_LIVE } from './pricing/content';
import { buttonClass } from './pricing/parts';

/** Facts of the product only. Nothing about the company is said here that the owner has not supplied. */
export function AboutPage() {
  const waiting = [
    !APP_IN_STORES && 'The Android and iPhone app. It cannot be installed yet and will be part of Growth.',
    'Setups made for particular trades. We offer each one only after real shops have worked with it.',
    !ONLINE_PAYMENTS_LIVE && 'Paid plans. The free trial is open; paying online is not.',
  ].filter((x) => x !== false);
  return (
    <TextPage title="About GoDevsFlow" intro="GoDevsFlow is business software by TeamGoDevs. It keeps the counter, the godown and the books of a business in one place, so that nobody has to type the same thing twice.">
      <Section title="Whom it is for">
        <p>Shops and traders in India who bill with GST, keep stock and give credit. You can start with one counter, and add branches, staff and accounts later.</p>
      </Section>
      <Section title="What it does">
        <List items={[
          'You make a bill, and the item leaves your stock and the money is recorded at the same moment.',
          'You see what is running low, what you owe and who owes you.',
          'With the Growth plan the same bills feed your profit and loss and your balance sheet.',
        ]} />
      </Section>
      <Section title="How we treat your figures and your data">
        <List items={[
          'Amounts are stored in whole paise, so totals do not drift by rounding.',
          'A finished entry is reversed, not quietly changed. A log shows who changed what.',
          'Each business is kept apart from the others inside the database.',
          'Our support staff can open your records only when the owner allows it, for a limited time.',
          <>We do not sell data or use it for advertising. See the <Link className={LINK} to="/privacy">privacy policy</Link>.</>,
        ]} />
      </Section>
      <Section title="What is not ready yet">
        <p>We would rather say it here than let you find out later:</p>
        <List items={waiting} />
      </Section>
      <Section title="Try it, or ask us">
        <p>Run. Manage. Grow. The best way to know whether it fits is to enter a few of your own items and make a bill.</p>
        <div className="flex flex-wrap gap-3">
          <Link to="/register" className={buttonClass('solid')}>Start free trial <ArrowRight className="size-4" aria-hidden /></Link>
          <Link to="/contact" className={buttonClass('outline')}>Write to us</Link>
        </div>
      </Section>
    </TextPage>
  );
}
