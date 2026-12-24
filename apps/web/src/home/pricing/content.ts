import type { FEATURES, FeatureId } from '@godevsflow/shared/entitlements';
import { SUPPORT_EMAIL } from '@godevsflow/shared/site';

/**
 * Every word and every claim of the pricing part of the homepage. Correct a claim here and nowhere else.
 *
 * The claims follow table (a) of docs/website/PLAN_ENTITLEMENT_AUDIT.md.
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
    audience: 'For businesses getting started and getting organised.',
    listTitle: 'What you get',
    points: [
      { text: 'Works in the web browser, on a computer or phone' },
      { text: 'GST billing, returns and quotations' },
      { text: 'Stock, customers and suppliers' },
      { text: 'Money in and out, expenses and dues' },
      { text: 'Alerts and tasks' },
      { text: 'Ready-made setup for your kind of shop', note: 'In preparation', later: true },
    ],
    limit: APP_IN_STORES ? 'The Android and iPhone app is part of Growth, not of Starter.' : 'The Android and iPhone app will come with Growth, not with Starter.',
    action: 'Start free trial', subject: 'Question about Starter',
  },
  growth: {
    name: 'Growth', sale: 'trial', tag: 'For teams',
    audience: 'For growing businesses with a team and busy days.',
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
    audience: 'For businesses ready to connect and automate.',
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
  agreement: { label: 'Talk to us', meaning: 'only by agreement, not a standard feature' },
  planned: { label: 'Planned', meaning: 'not available today' },
  no: { label: 'Not included', meaning: 'not part of the plan' },
};

const yes = (text?: string, detail?: string): Cell => ({ kind: 'yes', text, detail });
const no = (text?: string): Cell => ({ kind: 'no', text });
const limited = (text: string, detail?: string): Cell => ({ kind: 'limited', text, detail });
const agreement = (text?: string): Cell => ({ kind: 'agreement', text });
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
        tip: 'Basic covers billing, stock, customers, suppliers and purchases, with money in and out, expenses, dues and GST totals. Full adds purchase orders, accounts with financial statements, staff records and documents. Payroll and projects are not part of it.',
        cells: {
          starter: limited('Basic', 'Billing, stock, customers and purchases'), growth: yes('Full', 'Everything in Basic and the four below'),
          professional: yes('Full', 'As in Growth'), enterprise: yes('Full', 'Agreed with you'),
        },
      },
      { id: 'orders', name: 'Purchase orders', summary: 'Order from suppliers, then receive against the order', cells: feature('purchasing.orders', 'available', fromGrowth) },
      { id: 'accounts', name: 'Accounts', summary: 'Journals, profit and loss, balance sheet', cells: fromGrowth },
      { id: 'staff', name: 'Staff records', summary: 'Attendance and leave', cells: fromGrowth },
      { id: 'documents', name: 'Documents', summary: 'Files kept with your business records', cells: fromGrowth },
      {
        id: 'industry', name: 'Industry pack', summary: 'Setup for your kind of shop',
        tip: 'A pack prepares GoDevsFlow for one trade, with its own words, item groups and reports. The first packs are in preparation; see Industries on this page.',
        cells: { starter: planned('One kind of shop', 'In preparation'), growth: planned('One kind of shop', 'In preparation'), professional: planned(undefined, 'More than one trade'), enterprise: agreement() },
      },
      {
        id: 'reports', name: 'Advanced reports', summary: 'Reports and dashboards you build yourself',
        cells: feature('analytics.advanced', 'planned', {
          starter: limited('Standard reports'), growth: limited('Standard reports', 'And financial statements'), professional: planned(), enterprise: planned(),
        }),
      },
      {
        id: 'automation', name: 'Automation', summary: 'Steps that run by themselves',
        cells: feature('automation.advanced', 'planned', {
          starter: limited('Alerts and tasks'), growth: limited('Alerts, tasks, approvals', 'Approvals for purchase orders and leave'), professional: planned(), enterprise: agreement(),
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
      { id: 'integrations', name: 'Custom integrations', summary: 'Built for a system you already use', cells: { starter: no(), growth: no(), professional: planned(), enterprise: agreement() } },
    ],
  },
  {
    group: 'Intelligence, hosting and support',
    rows: [
      { id: 'ai', name: 'AI intelligence', summary: 'Questions answered from your own data', cells: feature('ai.assistant', 'planned', { starter: no('Not available yet'), growth: no('Not available yet'), professional: planned(), enterprise: planned() }) },
      {
        id: 'database', name: 'Dedicated database', summary: 'Kept apart from other customers',
        tip: 'Every business is already separated from the others inside a shared database. A dedicated one would be an installation for you alone, set up by our team after we agree on it.',
        cells: feature('infrastructure.dedicated', 'planned', { starter: no(), growth: no(), professional: no(), enterprise: agreement('Can be discussed') }),
      },
      { id: 'support', name: 'Priority support', summary: 'More than help by email', cells: feature('support.priority', 'planned', { starter: limited('Email support'), growth: limited('Email support'), professional: planned(), enterprise: agreement() }) },
    ],
  },
];

// ---- upgrade path --------------------------------------------------------------------------------------------

export const PATH: Record<PlanId, { value: string; text: string; label: string; adds: string }> = {
  starter: { value: 'Get organised', text: 'Bills, stock and dues in one place instead of notebooks and spreadsheets.', label: 'Begins with', adds: 'billing, stock, customers, purchases' },
  growth: { value: 'Work as a team', text: 'Purchase orders wait for the right person, and staff and accounts are in the same system as your bills.', label: 'Adds', adds: `purchase orders, approvals, accounts, staff, documents, phone app${APP_IN_STORES ? '' : ' when released'}` },
  professional: { value: 'Connect your tools', text: 'For businesses whose website or other software should read from GoDevsFlow instead of someone copying by hand.', label: 'Planned', adds: 'public API, webhooks' },
  enterprise: { value: 'Shape it around you', text: 'Infrastructure and integrations are talked through with you and agreed before you start.', label: 'Can be discussed', adds: 'dedicated database, custom integrations' },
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
  pricePendingNote: 'Nothing to pay to start the trial.',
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
  compareIntro: 'What each plan includes today, and what is still to come.',
  compareCaption: 'Features of the Starter, Growth, Professional and Enterprise plans. Professional is not on sale yet.',
  compareFootnote: 'Standard reports for sales, stock and dues come with every plan.',

  pathTitle: 'Move up when the business asks for it',
  pathIntro: 'Each step keeps what you had before. Your records stay where they are.',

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
  { q: 'Can I start with Starter and upgrade later?', a: 'Yes. Choose Growth under Subscription & billing. You see the exact amount first and pay only the difference for the days left in your period. Growth starts once we have confirmed the payment, and your records stay where they are.' },
  { q: 'Can I use GoDevsFlow on my phone?', a: APP_IN_STORES
    ? 'Yes. The Android and iPhone app is part of Growth. Starter works in the web browser, on a phone too, and does not include the app.'
    : 'Every plan works in the web browser, on a phone too. The Android and iPhone app is part of Growth from the day it is released; it cannot be installed yet. Starter does not include the app.' },
  { q: 'What happens when I reach a limit of my plan?', a: 'Each plan covers a number of users, branches and stock locations. At the limit, one more cannot be added. Everyone and everything you already have keeps working, and you can move to a larger plan.' },
  { q: 'Can I buy additional modules?', a: 'Yes. Modules that are on sale can be ordered inside the app. You see the exact cost before you order, and the module starts once we have confirmed the payment. Switching a module off hides it but never deletes its records.' },
  { q: 'What is in the free trial?', a: `You get ${free(trialDays)} with exactly what the plan you choose includes, Starter or Growth, and no card is needed. Everything you enter stays when you subscribe. If the trial ends first, your records are kept but cannot be opened until your subscription starts.` },
  { q: 'How do I pay?', a: 'Inside the app, under Subscription & billing. Each order becomes an invoice, which you pay by UPI or bank transfer. TeamGoDevs checks each payment by hand, and your plan starts once it is confirmed. Your trial continues meanwhile, until its last day. If it ends before we confirm, access pauses until we do, so pay a few days early.' },
  { q: 'Can I cancel?', a: 'Yes, under Subscription & billing. Your plan runs until the end of the period you have paid for, and you can change your mind until then.' },
  { q: 'Do you support more than one branch?', a: 'Yes. Each branch has its own stock, invoice series and staff access, and the books come together for the whole business. How many branches each plan covers will be published with the prices. If you have more than one branch today, write to us before you choose.' },
  { q: 'Can I connect other applications?', a: 'Not directly today. You can bring in your item list and take out your reports as CSV files, which open in Excel. Growth can also import bank statements. A public API and webhooks are planned for Professional, which is not on sale yet.' },
  { q: 'Can we have a dedicated installation?', a: `It can be discussed as part of an Enterprise agreement. It is not a standard option. Write to ${SUPPORT_EMAIL} and tell us what you need.` },
];
