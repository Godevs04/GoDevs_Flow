import { Link } from 'react-router';
import { LINK, List, Mail, Section, TextPage } from './layout';
import { ONLINE_PAYMENTS_LIVE } from './pricing/content';

const UPDATED = '24 December 2026';

export function PrivacyPage() {
  return (
    <TextPage title="Privacy policy" updated={UPDATED} intro="GoDevsFlow is business software by TeamGoDevs. This policy covers the website, the web app and the iOS and Android apps.">
      <Section title="Who decides what happens to your data">
        <p>A business signs up for GoDevsFlow and records its own work in it: sales, stock, customers, staff. That business decides what it records and who can see it. We store and process those records for it.</p>
        <p>We decide how we use the details of the accounts themselves, such as your name and email, and our billing records.</p>
        <p>If you are a customer, patient or employee of a business that uses GoDevsFlow, contact that business first about its records. We help it answer you.</p>
      </Section>
      <Section title="What we collect">
        <List items={[
          <><b>Account:</b> name, email, phone number if given, a scrambled (hashed) password we cannot read, your role and branches.</>,
          <><b>Business:</b> name, address, contact details, GSTIN, PAN, logo and settings.</>,
          <><b>Business records:</b> products, stock, sales, purchases, expenses, accounts, customers and suppliers.</>,
          <><b>Staff records, where used:</b> contact and job details, attendance, leave, pay, bank and identity numbers, and documents.</>,
          <><b>Health records, where used:</b> pharmacies can record a patient, doctor and prescription with a sale. Clinics can record patients, visits and prescriptions.</>,
          <><b>Sign-in and security:</b> IP address, browser or app type, times of sign-in, and a log of who changed what.</>,
          <><b>Files</b> that people upload.</>,
          <><b>Subscription:</b> plan, invoices, and the reference, amount and status of each payment. We do not collect or store card numbers.</>,
          <><b>Enquiries and support:</b> what you write to us on the website, by email or inside the app, with the name, business, email and phone number you give, and our answers. If you ask for a call: your number and the time.</>,
        ]} />
      </Section>
      <Section title="What the mobile app uses on your phone">
        <List items={[
          <><b>Camera:</b> while you scan a barcode, and when you choose to take a picture of an item or a supplier’s bill. Barcodes are read on the phone and that picture is not saved or sent.</>,
          <><b>Photos:</b> only the pictures you take or choose for an item or a bill. They are sent to GoDevsFlow and stored with your business’s records. The app first removes the place and time stored inside the picture. It cannot see the rest of your photo library.</>,
          <><b>Face ID, fingerprint or passcode:</b> checked by your phone. We never receive it.</>,
          <><b>Storage:</b> your sign-in is kept in the phone’s secure storage. A sale or goods receipt that is unfinished or could not be confirmed is kept until it is settled.</>,
        ]} />
        <p>The app does not use your location, contacts or microphone. It has no advertising, no tracking and no third-party analytics or crash-reporting tools.</p>
      </Section>
      <Section title="Cookies">
        <p>The web app uses one essential cookie that keeps you signed in, and remembers your chosen branch in the browser. There are no advertising or analytics cookies.</p>
      </Section>
      <Section title="How we use data">
        <List items={['To run the service and keep each business’s records separate.', 'To keep accounts secure and investigate misuse.', 'To send the messages your account needs, such as confirming your email address or setting a new password.', 'To bill for subscriptions and meet tax law.', 'To answer enquiries and give support.']} />
        <p>We do not sell data or use it for advertising.</p>
      </Section>
      <Section title="Who else receives it">
        <List items={[
          <>Our <b>hosting and file storage</b> providers, who store it for us.</>,
          <><b>Email and WhatsApp</b> delivery, when messages are sent through GoDevsFlow, or by us about your account. These receive the address or number and the message.</>,
          <><b>Razorpay</b>, our payment provider, when you pay online for your GoDevsFlow subscription. Razorpay handles card, UPI and bank details under its own policy. We receive the reference, amount and status of the payment.</>,
          <><b>Payment providers</b> chosen by a business, when its own customers pay online. The provider handles card and bank details under its own policy.</>,
          <><b>Authorities</b>, when the law requires it.</>,
        ]} />
        <p>Our support staff can open a business’s account only when its owner grants access, for a limited time.</p>
      </Section>
      <Section title="How long we keep it">
        <List items={[
          <>Account and business records: while the business uses GoDevsFlow.</>,
          <>After a person deletes their account: their login details are erased at once. Records they made stay with the business.</>,
          <>After an owner closes a business: its data can be restored for 30 days, then it is erased. Backups are overwritten in their normal cycle.</>,
          <>Enquiries and support conversations: until we delete them. You can ask us to delete yours.</>,
          <>Our own tax invoices and payment records for a subscription: as long as Indian tax and company law requires.</>,
        ]} />
      </Section>
      <Section title="Security">
        <p>Connections are encrypted. Each business is separated inside the database, passwords are hashed, access follows roles, and changes are logged. No system is perfectly secure; if a breach affects you, we will tell you and the authorities as the law requires.</p>
      </Section>
      <Section title="Your choices and rights">
        <p>You can ask to see, correct or delete your personal data, or withdraw consent. Many details can be corrected in the app. You can <Link className={LINK} to="/delete-account">delete your account</Link> yourself. For anything else, or a complaint, use the <Link className={LINK} to="/contact">contact form</Link> or write to <Mail />.</p>
      </Section>
      <Section title="Children">
        <p>GoDevsFlow accounts are for people working in a business, not for children. A business such as a school or clinic may record details of children and is responsible for having permission.</p>
      </Section>
      <Section title="Changes">
        <p>We will change the date above when this policy changes, and tell account owners about important changes.</p>
      </Section>
    </TextPage>
  );
}

export function TermsPage() {
  return (
    <TextPage title="Terms and conditions" updated={UPDATED} intro="These terms apply when you use GoDevsFlow, by TeamGoDevs. By creating an account or using the service, you accept them.">
      <Section title="The service">
        <p>GoDevsFlow is software for running a business: billing, stock, purchasing, accounts, staff and modules for particular industries. What you can use depends on the plan, the modules switched on and your permissions.</p>
      </Section>
      <Section title="Accounts and administrators">
        <List items={[
          'The person who registers a business is its owner and must have the right to act for it.',
          'The owner and administrators decide who has access and what each person may do. They are responsible for the people they add.',
          'Keep your password private and tell us at once if someone else has used your account.',
        ]} />
      </Section>
      <Section title="Subscription, billing and renewal">
        <List items={[
          'A new business may start with a free trial. No payment details are needed.',
          'Plans are charged monthly or yearly in advance, in Indian rupees. You see the full amount, with GST if it applies, before you order.',
          ONLINE_PAYMENTS_LIVE
            ? 'Subscriptions are paid online, in the web app, through our payment provider Razorpay. A paid plan starts once the payment is confirmed, not before.'
            : 'Paid plans are not open yet. When they are, subscriptions are paid online, in the web app, through our payment provider Razorpay. A paid plan starts once the payment is confirmed, not before.',
          'Each order produces an invoice. Until you cancel, a subscription renews by itself: when a period ends, the next one begins and you receive its invoice, payable by the date shown on it. We do not take money by ourselves: you pay each invoice.',
          'If an invoice is not paid, paid modules may pause after a grace period. Your records are kept.',
          'If you move to a smaller plan, unused value is credited to later invoices.',
        ]} />
      </Section>
      <Section title="Cancelling">
        <p>The owner can cancel in the web app under Subscription &amp; billing. The plan then ends when the paid period ends. Closing a business is separate and erases its data; see <Link className={LINK} to="/delete-account">Delete account</Link>. Amounts already paid are refunded only where the law requires it or we agree in writing. <Link className={LINK} to="/refunds">Refunds and cancellation</Link> explains the steps.</p>
      </Section>
      <Section title="Your data">
        <p>Your business’s records belong to your business. You allow us to store and process them to provide the service. You are responsible for having the right to record them, for their accuracy, and for keeping records for as long as the law requires of you. Export what you need before closing a business.</p>
        <p>Our <Link className={LINK} to="/privacy">privacy policy</Link> explains how we handle personal data.</p>
      </Section>
      <Section title="Taxes, accounts and health records">
        <p>GoDevsFlow calculates and records from what you enter. It is not tax, accounting, legal or medical advice. Check invoices, returns, payroll and prescriptions before relying on them.</p>
      </Section>
      <Section title="Payments from your customers">
        <p>Money your customers pay you is between you, them and any payment provider you choose. We do not hold it.</p>
      </Section>
      <Section title="Fair use">
        <p>Do not break the law with the service, try to reach another business’s data, disrupt or overload it, spread harmful software, copy or resell it without permission, or use it to send unwanted messages.</p>
      </Section>
      <Section title="Availability and support">
        <p>We work to keep the service running but cannot promise it will never be interrupted. We may change features, and will give notice before removing something important that you pay for. For help, see <Link className={LINK} to="/support">Support</Link>.</p>
      </Section>
      <Section title="Suspension and ending">
        <p>We may suspend an account that breaks these terms, puts others at risk or stays unpaid. Unless it is urgent, we tell the owner first. You may stop at any time.</p>
      </Section>
      <Section title="Liability">
        <p>As far as the law allows, we are not liable for lost profit, lost business or indirect loss, and our total liability in any 12 months is limited to what you paid us for the service in those 12 months. Nothing here limits liability that cannot be limited by law.</p>
      </Section>
      <Section title="Law">
        <p>The laws of India apply to these terms, and Indian courts have jurisdiction.</p>
      </Section>
      <Section title="Changes">
        <p>We will change the date above when these terms change, and tell account owners about important changes before they apply.</p>
      </Section>
    </TextPage>
  );
}

/** What the product does today, in one place. It promises nothing beyond the terms. */
export function RefundsPage() {
  return (
    <TextPage title="Refunds and cancellation" updated={UPDATED} intro="How to stop a GoDevsFlow subscription, and what happens to your money and your records. This page explains the terms; it does not replace them.">
      <Section title="During the free trial">
        <p>There is nothing to pay and nothing to cancel. The trial ends by itself on its last day. Your records are kept, but cannot be opened until you subscribe.</p>
      </Section>
      {!ONLINE_PAYMENTS_LIVE && (
        <Section title="Paid plans are not open yet">
          <p>Nobody can pay for a plan today. What follows applies from the day paid plans open.</p>
        </Section>
      )}
      <Section title="How to cancel">
        <List items={[
          <>The owner of the business opens <b>Subscription &amp; billing</b> in the web app and chooses <b>Cancel at period end</b>.</>,
          'The plan runs until the end of the period you have paid for. Until then everything works, and you can withdraw the cancellation in the same place.',
          'After that your records are kept, but cannot be opened until you subscribe again. Cancelling deletes nothing.',
        ]} />
      </Section>
      <Section title="Renewal">
        <p>Until you cancel, a subscription renews by itself: when a period ends, the next one begins and you receive its invoice. We do not take money by ourselves; you pay each invoice. If an invoice is not paid, access may pause after a grace period.</p>
      </Section>
      <Section title="Changing your plan">
        <List items={[
          'To a larger plan: you pay the difference for the days left in your period.',
          'To a smaller plan: the unused value becomes credit, which is used for your next invoices.',
          'An added module: remove it under Subscription & billing. It then ends with the period you have paid for.',
        ]} />
      </Section>
      <Section title="Refunds">
        <p>Amounts already paid are refunded only where the law requires it or we agree in writing.</p>
        <p>If you believe a payment was wrong, <Link className={LINK} to="/contact">write to us</Link> and give the number of the invoice.</p>
      </Section>
      <Section title="Closing the business account">
        <p>Closing is separate from cancelling, and it erases your records. See <Link className={LINK} to="/delete-account">Delete account</Link>. The full rules are in the <Link className={LINK} to="/terms">terms</Link>.</p>
      </Section>
    </TextPage>
  );
}
