import type { FEATURES, FeatureId } from '@godevsflow/shared/entitlements';
import { SUPPORT_EMAIL } from '@godevsflow/shared/site';

/**
 * Every word and every claim of the pricing part of the homepage. Correct a claim here and nowhere else.
 *
 * Each claim was checked against the code: docs/website/PRICING_ENTITLEMENT_DISCREPANCIES.md.
 */

// ---- switches ------------------------------------------------------------------------------------------------

/**
 * Has the owner approved the prices and limits in the console? While false the page shows no amount, no
 * monthly/yearly switch and no number of users, branches or stock locations. When true it shows the published ones.
 */
export const PRICES_APPROVED: boolean = false;
/** Can the phone app be installed from the App Store and Google Play? While false the page says that it is still to come. */
export const APP_IN_STORES: boolean = false;

const appNote = APP_IN_STORES ? undefined : 'When the app is released';

// ---- plans ---------------------------------------------------------------------------------------------------

export type PlanId = 'starter' | 'growth' | 'professional' | 'enterprise';
export const PLAN_IDS: readonly PlanId[] = ['starter', 'growth', 'professional', 'enterprise'];

export interface PlanContent {
  name: string;
  /**
   * trial:   on sale. Leads to registration, but only while the plan is in the published catalogue.
   * soon:    not on sale. Never leads to registration, whatever the catalogue says.
   * contact: by agreement.
   */
  sale: 'trial' | 'soon' | 'contact';
  /** A fact about the plan, shown as a small label. */
  tag: string;
  audience: string;
  listTitle: string;
  /** `later`: not available today, shown with a clock. Say so in `note` or in `listTitle` too. */
  points: readonly { text: string; note?: string; later?: boolean }[];
  /** What is good to know before choosing. */
  limit?: string;
  action: string;
  /** Subject of the email, for plans that start with one. */
  subject: string;
}

export const PLANS: Record<PlanId, PlanContent> = {
  starter: {
    name: 'Starter', sale: 'trial', tag: 'Essentials',
    audience: 'For a business that wants bills, stock and dues in one place.',
    listTitle: 'What you get',
    points: [
      { text: 'Works in the web browser, on a computer or phone' },
      { text: 'GST billing, quotations and sales returns' },
      { text: 'Stock, customers, suppliers and purchases' },
      { text: 'Money in and out, expenses and dues' },
      { text: 'Alerts and tasks' },
      { text: 'Ready-made setup for your kind of shop', note: 'In preparation', later: true },
    ],
    limit: APP_IN_STORES ? 'The Android and iPhone app is part of Growth, not of Starter.' : 'The Android and iPhone app will come with Growth, not with Starter.',
    action: 'Start free trial', subject: 'Question about Starter',
  },
  growth: {
    name: 'Growth', sale: 'trial', tag: 'For teams',
    audience: 'For a business that also needs accounts, purchase orders and staff records.',
    listTitle: 'Everything in Starter, plus',
    points: [
      { text: 'Purchase orders' },
      { text: 'Approvals for purchase orders and staff leave' },
      { text: 'Accounts, with profit and loss and balance sheet' },
      { text: 'Staff records, attendance and leave' },
      { text: 'Documents in one place' },
      { text: 'Android and iPhone app', note: appNote, later: !APP_IN_STORES },
    ],
    action: 'Start free trial', subject: 'Question about Growth',
  },
  professional: {
    name: 'Professional', sale: 'soon', tag: 'Coming soon',
    audience: 'For businesses that want their other software connected.',
    listTitle: 'Everything in Growth. Also planned:',
    points: [
      { text: 'A connection for your website or other software (public API)', later: true },
      { text: 'Automatic messages to your other software (webhooks)', later: true },
      { text: 'Advanced reports and automation', later: true },
      { text: 'Customer and supplier portals', later: true },
    ],
    limit: 'No date is set yet.',
    action: 'Ask about Professional', subject: 'Question about Professional',
  },
  enterprise: {
    name: 'Enterprise', sale: 'contact', tag: 'By agreement',
    audience: 'For organisations with infrastructure and integration needs of their own.',
    listTitle: 'What we can discuss with you',
    points: [
      { text: 'A database or installation of your own' },
      { text: 'Integrations with systems you already use' },
      { text: 'Room for more people and branches' },
      { text: 'The setup and support your team needs' },
    ],
    action: 'Contact sales', subject: 'Enterprise enquiry',
  },
};

// ---- comparison ----------------------------------------------------------------------------------------------

export type CellKind = 'yes' | 'no' | 'limited' | 'addon' | 'agreement' | 'planned';
export interface Cell {
  kind: CellKind;
  /** Replaces the usual word of the kind. */
  text?: string;
  detail?: string;
}
export const KIND: Record<CellKind, { label: string; meaning: string }> = {
  yes: { label: 'Included', meaning: 'part of the plan' },
  limited: { label: 'Limited', meaning: 'only the part that is named' },
  addon: { label: 'Add-on', meaning: 'can be bought separately' },
  agreement: { label: 'By agreement', meaning: 'not standard; we discuss it and agree it with you first' },
  planned: { label: 'Planned', meaning: 'not available today' },
  no: { label: 'Not included', meaning: 'not part of the plan' },
};

const yes = (text?: string, detail?: string): Cell => ({ kind: 'yes', text, detail });
const no = (): Cell => ({ kind: 'no' });
const limited = (text: string, detail?: string): Cell => ({ kind: 'limited', text, detail });
const agreement = (): Cell => ({ kind: 'agreement' });
const planned = (text?: string, detail?: string): Cell => ({ kind: 'planned', text, detail });
/** Part of the plan, but not a tick before it can be installed. */
const app = APP_IN_STORES ? yes() : planned('When released', 'Included from that day');
const fromGrowth: Cells = { starter: no(), growth: yes(), professional: yes(), enterprise: yes() };

type Cells = Record<PlanId, Cell>;

/**
 * Ties a row to the shared feature catalogue: when the state of the feature changes there, this no longer compiles and
 * the row has to be looked at again. Types only, because the catalogue would bring zod into the homepage.
 */
const feature = <I extends FeatureId>(_id: I, _state: (typeof FEATURES)[I]['state'], cells: Cells): Cells => cells;

export interface Capability {
  id: string; name: string; summary: string; tip?: string;
  /** Said next to every plan that includes it. */
  detail?: string;
  cells: Cells;
}

export const COMPARISON: readonly { group: string; rows: readonly Capability[] }[] = [
  {
    group: 'Where you work',
    rows: [
      { id: 'web', name: 'Web application', summary: 'In the browser, on a computer or phone', cells: { starter: yes(), growth: yes(), professional: yes(), enterprise: yes() } },
      { id: 'mobile', name: 'Mobile app', summary: 'Android and iPhone', cells: feature('mobile.access', 'available', { starter: no(), growth: app, professional: app, enterprise: app }) },
    ],
  },
  {
    group: 'Everyday business',
    rows: [
      {
        id: 'erp', name: 'Core ERP', summary: 'The daily work of the business',
        tip: 'ERP means one system for the daily work of a business. Basic: billing, stock, customers, suppliers, purchases, expenses, dues and GST totals. Full: Basic plus purchase orders, accounts, staff records and documents. Payroll and projects are in neither.',
        cells: {
          starter: limited('Basic', 'Billing, stock, customers and purchases'), growth: yes('Full', 'Basic plus the next four rows'),
          professional: yes('Full', 'As in Growth'), enterprise: yes('Full', 'Agreed with you'),
        },
      },
      {
        id: 'orders', name: 'Purchase orders', summary: 'Order in writing, then receive against it',
        tip: "The order you send a supplier before the goods arrive. Without it you still record the goods and the supplier's bill when they come, as in Starter.",
        cells: feature('purchasing.orders', 'available', fromGrowth),
      },
      { id: 'accounts', name: 'Accounts', summary: 'Profit and loss, balance sheet, journals, GST summary by HSN code', cells: fromGrowth },
      { id: 'staff', name: 'Staff records', summary: 'Attendance and leave', cells: fromGrowth },
      { id: 'documents', name: 'Documents', summary: 'Files kept with your business records', cells: fromGrowth },
      {
        id: 'industry', name: 'Industry pack', summary: 'Setup for your kind of shop',
        tip: 'A pack prepares GoDevsFlow for one trade, with its own words, item groups and reports. The first packs are in preparation; see Industries on this page.',
        cells: { starter: planned('One kind of shop', 'In preparation'), growth: planned('One kind of shop', 'In preparation'), professional: planned(undefined, 'More than one kind of shop'), enterprise: agreement() },
      },
      {
        id: 'reports', name: 'Reports', summary: 'Sales, stock and dues',
        cells: feature('analytics.advanced', 'planned', {
          starter: yes('Standard reports'), growth: yes('Standard reports', 'And financial statements'), professional: planned('Advanced reports', 'Ones you build yourself'), enterprise: planned('Advanced reports'),
        }),
      },
      {
        id: 'automation', name: 'Automation', summary: 'Steps that run by themselves',
        cells: feature('automation.advanced', 'planned', {
          starter: limited('Alerts and tasks'), growth: limited('Alerts, tasks, approvals', 'Approvals for purchase orders and leave'), professional: planned('Advanced automation'), enterprise: agreement(),
        }),
      },
    ],
  },
  {
    group: 'Connections',
    rows: [
      {
        id: 'api', name: 'Public API', summary: 'For your website and other software',
        tip: 'A documented way for other software to read your customers, items, stock, bills and payments, and to add new customers. A developer is needed to use it. It is planned for Professional.',
        cells: feature('api.public_access', 'preview', { starter: no(), growth: no(), professional: planned(), enterprise: agreement() }),
      },
      {
        id: 'webhooks', name: 'Webhooks', summary: 'Messages to your other systems',
        tip: 'A message to another system when something happens, such as a new bill, so that system does not have to keep asking. Planned for Professional.',
        cells: feature('api.webhooks', 'preview', { starter: no(), growth: no(), professional: planned(), enterprise: agreement() }),
      },
      { id: 'portals', name: 'Customer and supplier portals', summary: 'A sign-in for the people you trade with', cells: feature('portal.customer', 'planned', { starter: no(), growth: no(), professional: planned(), enterprise: planned() }) },
      { id: 'integrations', name: 'Custom integrations', summary: 'Built for a system you already use', cells: { starter: no(), growth: no(), professional: no(), enterprise: agreement() } },
    ],
  },
  {
    group: 'Intelligence, hosting and support',
    rows: [
      { id: 'ai', name: 'AI intelligence', summary: 'Questions answered from your own data', cells: feature('ai.assistant', 'planned', { starter: no(), growth: no(), professional: planned(), enterprise: planned() }) },
      {
        id: 'database', name: 'Dedicated database', summary: 'Kept apart from other customers',
        tip: 'Every business is already separated from the others inside a shared database. A dedicated one would be an installation for you alone, set up by our team after we agree on it.',
        cells: feature('infrastructure.dedicated', 'planned', { starter: no(), growth: no(), professional: no(), enterprise: agreement() }),
      },
      { id: 'support', name: 'Support', summary: 'Help when you have a question', cells: feature('support.priority', 'planned', { starter: yes('Email support'), growth: yes('Email support'), professional: planned('Priority support'), enterprise: agreement() }) },
    ],
  },
];

// ---- upgrade path --------------------------------------------------------------------------------------------

/** What each step is worth and when it makes sense. The features themselves are in the comparison. */
export const PATH: Record<PlanId, { value: string; text: string; label: string; when: string }> = {
  starter: { value: 'Get organised', text: 'See what you sold, what is in stock and who owes you, without searching through notebooks.', label: 'Fits when', when: 'you want the daily work off paper' },
  growth: { value: 'Work as a team', text: 'Your bills feed your profit and loss, and a purchase order can wait for your approval before it goes ahead.', label: 'Fits when', when: 'others buy, do the accounts or work alongside you' },
  professional: { value: 'Connect your tools', text: 'Planned so that your website or other software can read from GoDevsFlow, instead of someone copying by hand.', label: 'Will fit when', when: 'you type the same details into two systems' },
  enterprise: { value: 'Shape it around you', text: 'A database of your own, links to your systems and support are discussed and agreed before you start.', label: 'Fits when', when: 'a standard plan does not cover your needs' },
};

// ---- texts ---------------------------------------------------------------------------------------------------

const days = (n: number | undefined, known: (n: number) => string, unknown: string) => (n ? known(n) : unknown);

export const TEXT = {
  eyebrow: 'Plans',
  title: 'Choose the plan that grows with your business.',
  intro: 'Start with the essentials. Unlock more capabilities as your operations expand. GoDevsFlow gives you one connected platform for every stage of business growth.',
  reassurance: (n?: number) => `Start with a ${days(n, (d) => `${d}-day free trial`, 'free trial')}. Upgrade when you're ready.`,
  trialNote: (n?: number) => days(n, (d) => `${d} days free, no card needed`, 'Free trial, no card needed'),

  pricePending: 'Pricing available soon',
  pricePendingNote: 'You see it before you order.',
  priceAgreed: 'Priced for your needs',
  priceAgreedNote: 'We work it out with you.',
  priceSoon: 'Not on sale yet',
  priceSoonNote: 'We share the price when it opens.',
  addonsNote: 'Added to a plan from inside the app. Some modules need others, which then join the order.',
  priceTerms: 'All prices are in rupees and exclude GST.',

  closedNote: 'This plan cannot be started online just now. Write to us and we will help.',
  failedNote: 'We could not check this plan just now. Refresh the page, or write to us.',

  compareButton: 'Compare all features',
  compareTitle: 'Compare the plans',
  compareIntro: 'What each plan includes, and what is still to come. Professional is not on sale yet.',
  compareCaption: 'Features of the Starter, Growth, Professional and Enterprise plans. Professional is not on sale yet.',
  compareFootnote: 'Not sure? Start with Starter. You can try Growth during the same trial.',

  pathTitle: 'Move up when the business asks for it',
  pathIntro: 'Moving from Starter to Growth keeps your records and everything you already use.',

  faqEyebrow: 'Questions',
  faqTitle: 'Before you start',
  faqMore: 'Something else on your mind?',

  finalTitle: 'Your business deserves a platform that grows with it.',
  finalText: 'Add your items and start billing. Move the rest over when you are ready.',
  finalPrimary: (n?: number) => `Start your ${days(n, (d) => `${d}-day free trial`, 'free trial')}`,
  finalSecondary: 'Talk to our team',
  finalSubject: 'Question about GoDevsFlow',
} as const;

// ---- questions -----------------------------------------------------------------------------------------------

const free = (n?: number) => days(n, (d) => `${d} days`, 'a free period');

export const faq = (trialDays?: number): readonly { q: string; a: string }[] => [
  { q: 'Can I start with Starter and upgrade later?', a: 'Yes. Choose Growth under Subscription & billing. During the trial you can switch at once and free of charge, and the trial still ends on the same day. On a paid plan you see the exact amount first and pay only the difference for the days left in your period; Growth then starts once we have confirmed the payment. Your records stay where they are.' },
  { q: 'Can I use GoDevsFlow on my phone?', a: APP_IN_STORES
    ? 'Yes. The Android and iPhone app is part of Growth. Starter works in the web browser, on a phone too, and does not include the app.'
    : 'Every plan works in the web browser, on a phone too. The Android and iPhone app is part of Growth from the day it is released; it cannot be installed yet. Starter does not include the app.' },
  { q: 'What happens when I reach a limit of my plan?', a: 'Each plan covers a number of users, branches and stock locations. At the limit, one more cannot be added. Everyone and everything you already have keeps working. You can move from Starter to Growth, or write to us.' },
  { q: 'Can I buy additional modules?', a: 'Some, yes. The modules on sale are listed inside the app, and what is left to add depends on your plan. You see the exact cost before you order, and the module starts once we have confirmed the payment. It renews with your plan until you remove it under Subscription & billing; switching it off only hides it. Its records are never deleted.' },
  { q: 'What is in the free trial?', a: `You get ${free(trialDays)} with exactly what the plan you choose includes, Starter or Growth, and no card is needed. Everything you enter stays when you subscribe. If the trial ends first, your records are kept but cannot be opened until your subscription starts.` },
  { q: 'How do I pay?', a: 'Inside the app, under Subscription & billing. Each order becomes an invoice, which you pay by UPI or bank transfer. TeamGoDevs checks each payment by hand, and your plan starts once it is confirmed. Your trial continues meanwhile, until its last day. If it ends before we confirm, access pauses until we do, so pay a few days early.' },
  { q: 'Can I cancel?', a: 'Yes, under Subscription & billing. Until you cancel, your plan renews by itself and each new period brings an invoice. After you cancel, it runs until the end of the period you have paid for, and you can change your mind until then. After that your records are kept, but cannot be opened until you subscribe again.' },
  { q: 'Do you support more than one branch?', a: 'Yes. Each branch has its own stock, invoice series and staff access, and the books come together for the whole business. How many branches each plan covers will be published with the prices. If you have more than one branch today, write to us before you choose.' },
  { q: 'Can I connect other applications?', a: 'Not directly today. You can bring in your item list and take out your reports as CSV files, which open in Excel. Growth can also import bank statements. A public API and webhooks are planned for Professional, which is not on sale yet.' },
  { q: 'Can we have a dedicated installation?', a: `It can be discussed as part of an Enterprise agreement. It is not a standard option. Write to ${SUPPORT_EMAIL} and tell us what you need.` },
];
