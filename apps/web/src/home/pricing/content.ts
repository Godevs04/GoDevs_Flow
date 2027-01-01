import type { FEATURES, FeatureId } from '@godevsflow/shared/entitlements';

/**
 * Every word and every claim about plans, payment and support on the public pages. Correct a claim here and nowhere else.
 * What a plan costs, how much it allows and what it includes comes from the published plans on the server. The words here
 * say it; a line or a cell with `needs` disappears when the published plan does not have it.
 *
 * Each claim was checked against the code: docs/website/PRICING_ENTITLEMENT_DISCREPANCIES.md.
 */

// ---- switches ------------------------------------------------------------------------------------------------

/**
 * Has the owner approved the prices and limits in the console? While false the page shows no amount, no
 * monthly/yearly switch and no number of users, branches or stock locations. When true it shows the published ones.
 */
export const PRICES_APPROVED: boolean = true;
/** Can the phone app be installed from the App Store and Google Play? While false the page says that it is still to come. */
export const APP_IN_STORES: boolean = false;
/**
 * Can a subscription be paid for online today? Set it to true only when Razorpay works with real payments. While false
 * the pages say that the trial is open and paid plans are not. Money is never taken without the customer paying.
 */
export const ONLINE_PAYMENTS_LIVE: boolean = false;

/** Length of the free trial, decided by the owner. Said until the published plans are loaded, which may correct it. */
export const TRIAL_DAYS = 14;

const appNote = APP_IN_STORES ? undefined : 'When the app is released';

// ---- plans ---------------------------------------------------------------------------------------------------

export type PlanId = 'starter' | 'growth' | 'professional' | 'enterprise';
export const PLAN_IDS: readonly PlanId[] = ['starter', 'growth', 'professional', 'enterprise'];
/** Shown only while the server has it on sale, so that the page never offers it before it can be bought. */
export const WHEN_ON_SALE: readonly PlanId[] = ['professional'];
export const isPublicPlan = (code: string): code is PlanId => (PLAN_IDS as readonly string[]).includes(code);

/** What the published plan must have for a claim to stand. */
export type Needs = { feature: FeatureId } | { module: string };

export interface PlanContent {
  name: string;
  /**
   * trial:   on sale. Leads to registration, but only while the plan is in the published catalogue.
   * contact: by agreement. Leads to the enquiry form, whatever the catalogue says.
   */
  sale: 'trial' | 'contact';
  /** A fact about the plan, shown as a small label. */
  tag: string;
  audience: string;
  listTitle: string;
  /** `later`: not available today, shown with a clock. Say so in `note` or in `listTitle` too. */
  points: readonly { text: string; note?: string; later?: boolean; needs?: Needs }[];
  /** What is good to know before choosing. */
  limit?: string;
  action: string;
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
    action: 'Start free trial',
  },
  growth: {
    name: 'Growth', sale: 'trial', tag: 'For teams',
    audience: 'For a business that also needs accounts, staff records and prices for dealers.',
    listTitle: 'Everything in Starter, plus',
    points: [
      { text: 'Purchase orders', needs: { feature: 'purchasing.orders' } },
      { text: 'Approvals for purchase orders and staff leave' },
      { text: 'Accounts, with profit and loss and balance sheet' },
      { text: 'Staff records, attendance and leave' },
      { text: 'Payroll and payslips', needs: { module: 'payroll' } },
      { text: 'Projects, tasks and timesheets', needs: { module: 'projects' } },
      { text: 'Price lists for dealers', note: 'One price per item in each list', needs: { feature: 'wholesale.price_lists' } },
      { text: 'Sales orders, delivered in parts', needs: { feature: 'wholesale.sales_orders' } },
      { text: 'Documents in one place' },
      { text: 'Android and iPhone app', note: appNote, later: !APP_IN_STORES },
    ],
    action: 'Start free trial',
  },
  professional: {
    name: 'Professional', sale: 'trial', tag: 'For wholesale',
    audience: 'For a wholesaler or a larger business with many dealers, or with other software to connect.',
    listTitle: 'Everything in Growth, plus',
    points: [
      { text: 'Dealer classes with their own prices, discounts, credit limits and days', needs: { feature: 'wholesale.advanced' } },
      { text: 'Prices by quantity, category or design, with start and end dates', needs: { feature: 'wholesale.advanced' } },
      { text: 'Price changes that wait for approval', needs: { feature: 'wholesale.advanced' } },
      { text: 'Quotation to order, back orders and order returns', needs: { feature: 'wholesale.advanced' } },
      { text: 'Dealer reports: sales, dues, margin and deliveries', needs: { feature: 'wholesale.advanced' } },
      { text: 'Public API and webhooks', needs: { feature: 'api.public_access' } },
    ],
    action: 'Start free trial',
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
    action: 'Contact sales',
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
const fromProfessional: Cells = { starter: no(), growth: no(), professional: yes(), enterprise: yes() };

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
  /** The published plan decides whether it is included. Enterprise is agreed and stays as written. */
  needs?: Needs;
  cells: Cells;
}

export const COMPARISON: readonly { group: string; rows: readonly Capability[] }[] = [
  {
    group: 'Where you work',
    rows: [
      { id: 'web', name: 'Web application', summary: 'In the browser, on a computer or phone', cells: { starter: yes(), growth: yes(), professional: yes(), enterprise: yes() } },
      { id: 'mobile', name: 'Mobile app', summary: 'Android and iPhone', needs: { feature: 'mobile.access' }, cells: feature('mobile.access', 'available', { starter: no(), growth: app, professional: app, enterprise: app }) },
    ],
  },
  {
    group: 'Everyday business',
    rows: [
      {
        id: 'erp', name: 'Core ERP', summary: 'The daily work of the business',
        tip: 'ERP means one system for the daily work of a business. Basic: billing, stock, customers, suppliers, purchases, expenses, dues and GST totals. Full: Basic plus purchase orders, accounts, staff records and documents.',
        cells: { starter: limited('Basic', 'Billing, stock, customers and purchases'), growth: yes('Full', 'Basic plus the next four rows'), professional: yes('Full', 'As in Growth'), enterprise: yes('Full', 'Agreed with you') },
      },
      {
        id: 'orders', name: 'Purchase orders', summary: 'Order in writing, then receive against it',
        tip: "The order you send a supplier before the goods arrive. Without it you still record the goods and the supplier's bill when they come, as in Starter.",
        needs: { feature: 'purchasing.orders' }, cells: feature('purchasing.orders', 'available', fromGrowth),
      },
      { id: 'accounts', name: 'Accounts', summary: 'Profit and loss, balance sheet, journals, GST summary by HSN code', needs: { module: 'accounting' }, cells: fromGrowth },
      { id: 'staff', name: 'Staff records', summary: 'Attendance and leave', needs: { module: 'hrm' }, cells: fromGrowth },
      { id: 'documents', name: 'Documents', summary: 'Files kept with your business records', needs: { module: 'documents' }, cells: fromGrowth },
      { id: 'payroll', name: 'Payroll', summary: 'Salary, deductions you set, payslips', needs: { module: 'payroll' }, cells: fromGrowth },
      { id: 'projects', name: 'Projects', summary: 'Tasks, milestones, budgets, timesheets', needs: { module: 'projects' }, cells: fromGrowth },
      {
        id: 'industry', name: 'Industry pack', summary: 'Setup for your kind of shop',
        tip: 'A pack prepares GoDevsFlow for one trade, with its own words, item groups and reports. Packs are in preparation.',
        cells: { starter: planned('One kind of shop', 'In preparation'), growth: planned('One kind of shop', 'In preparation'), professional: planned('One kind of shop', 'In preparation'), enterprise: agreement() },
      },
      {
        id: 'reports', name: 'Reports', summary: 'Sales, stock and dues',
        cells: { starter: yes('Standard reports'), growth: yes('Standard reports', 'And financial statements'), professional: yes('Standard reports', 'And financial statements, dealer reports'), enterprise: yes('Standard reports', 'And financial statements') },
      },
      {
        id: 'automation', name: 'Alerts and approvals', summary: 'Reminders, and a yes before something goes ahead',
        cells: feature('automation.approvals', 'available', {
          starter: limited('Alerts and tasks'), growth: yes('Alerts, tasks, approvals', 'Approvals for purchase orders and leave'), professional: yes('Alerts, tasks, approvals', 'Price changes too'), enterprise: yes('Alerts, tasks, approvals', 'As in Growth'),
        }),
      },
    ],
  },
  {
    group: 'Dealers and wholesale',
    rows: [
      {
        id: 'lists', name: 'Dealer price lists', summary: 'The right price by itself on every bill',
        tip: 'You give a customer a list with your price for each item, and bills, quotations and orders use it. In Growth a list holds one price per item. Quantities, dates and discounts by category are part of the price rules below.',
        needs: { feature: 'wholesale.price_lists' }, cells: feature('wholesale.price_lists', 'available', { ...fromGrowth, growth: yes('Included', 'One price per item') }),
      },
      { id: 'sales-orders', name: 'Sales orders', summary: 'Keep the stock, deliver in parts, bill what goes out', needs: { feature: 'wholesale.sales_orders' }, cells: feature('wholesale.sales_orders', 'available', fromGrowth) },
      {
        id: 'price-rules', name: 'Price rules', summary: 'By quantity, category or design, with versions and approval',
        tip: 'Several lists can apply to one dealer. Your order of importance decides, and every earlier version of a list can be brought back.',
        needs: { feature: 'wholesale.advanced' }, cells: feature('wholesale.advanced', 'available', fromProfessional),
      },
      { id: 'dealers', name: 'Dealer classes', summary: 'Discount, credit limit and credit days for a whole group', needs: { feature: 'wholesale.advanced' }, cells: fromProfessional },
      { id: 'back-orders', name: 'Back orders and order returns', summary: 'What is still missing, and who gets it when it comes', needs: { feature: 'wholesale.advanced' }, cells: fromProfessional },
    ],
  },
  {
    group: 'Connections, hosting and support',
    rows: [
      {
        id: 'integrations', name: 'Links to other software', summary: 'Work with the systems you already use',
        tip: 'Every plan brings in your item list and takes out your reports as CSV files, which open in Excel. From Growth on you can also import bank statements. We build a link to another system only by agreement, under Enterprise.',
        cells: { starter: limited('CSV files', 'Items in, reports out'), growth: limited('CSV files', 'And bank statements'), professional: limited('CSV files', 'And the public API'), enterprise: agreement() },
      },
      {
        id: 'api', name: 'Public API and webhooks', summary: 'For your own programmer',
        tip: 'Your programmer can read items, stock, customers and bills with a key that you make and can take back, and be told when something happens. The links themselves are not part of the plan.',
        needs: { feature: 'api.public_access' }, cells: feature('api.public_access', 'available', { ...fromProfessional, enterprise: agreement() }),
      },
      {
        id: 'database', name: 'Dedicated database', summary: 'Kept apart from other customers',
        tip: 'Every business is already separated from the others inside a shared database. A dedicated one would be an installation for you alone, set up by our team after we agree on it.',
        cells: feature('infrastructure.dedicated', 'planned', { starter: no(), growth: no(), professional: no(), enterprise: agreement() }),
      },
      { id: 'support', name: 'Support', summary: 'The Support page shows how to reach us', cells: { starter: yes('Standard support'), growth: yes('Standard support'), professional: yes('Standard support'), enterprise: agreement() } },
    ],
  },
];

// ---- upgrade path --------------------------------------------------------------------------------------------

/** What each step is worth and when it makes sense. The features themselves are in the comparison. */
export const PATH: Record<PlanId, { value: string; text: string; when: string }> = {
  starter: { value: 'Get organised', text: 'See what you sold, what is in stock and who owes you, without searching through notebooks.', when: 'you want the daily work off paper' },
  growth: { value: 'Work as a team', text: 'Your bills feed your profit and loss, and a purchase order can wait for your approval before it goes ahead.', when: 'others buy, do the accounts or work alongside you' },
  professional: { value: 'Run your wholesale', text: 'Each class of dealer has its own prices and credit, and you see what is still to be delivered and to whom.', when: 'many dealers buy from you at different prices' },
  enterprise: { value: 'Shape it around you', text: 'A database of your own, links to your systems and support are discussed and agreed before you start.', when: 'a standard plan does not cover your needs' },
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
  enquiryNote: 'Tell us what you need. It takes a minute.',
  addonsNote: 'Added to a plan from inside the app. Some modules need others, which then join the order.',
  priceTerms: (gstRate?: number) => (gstRate ? 'All prices are in rupees and exclude GST.' : 'All prices are in rupees. No GST is added.'),

  /** The third fact under the headline of the homepage. */
  heroFact: ONLINE_PAYMENTS_LIVE ? 'Pay online, inside the app' : 'Works in your web browser',
  /** The last of the three steps on the homepage. */
  buyStep: `Choose a plan inside the app, and add modules if you need them. You see the exact amount before you order. ${ONLINE_PAYMENTS_LIVE ? 'Pay online, and your plan starts once the payment is confirmed.' : 'Paid plans are not open yet; they will be paid online.'}`,

  closedNote: 'This plan cannot be started online just now. Write to us and we will help.',
  failedNote: 'We could not check this plan just now. Refresh the page, or write to us.',

  compareButton: 'Compare all features',
  compareTitle: 'Compare the plans',
  compareIntro: 'What each plan includes, and what is still to come.',
  compareCaption: 'Features of all plans.',
  compareFootnote: 'Not sure? Start with Starter. You can try a larger plan during the same trial.',

  pathTitle: 'Move up when the business asks for it',
  pathIntro: 'Moving to a larger plan keeps your records and everything you already use.',

  faqEyebrow: 'Questions',
  faqTitle: 'Before you start',
  faqAll: 'See all questions',
  faqMore: 'Something else on your mind?',
  faqWrite: 'Write to us',

  finalTitle: 'Your business deserves a platform that grows with it.',
  finalText: 'Add your items and start billing. Move the rest over when you are ready.',
  finalPrimary: (n?: number) => `Start your ${days(n, (d) => `${d}-day free trial`, 'free trial')}`,
  finalSecondary: 'Talk to our team',
} as const;

// ---- questions -----------------------------------------------------------------------------------------------

export interface Question { q: string; a: string }
const free = (n?: number) => days(n, (d) => `${d} days`, 'a free period');

/** About the plans: on the homepage and on the page of all questions. */
export const planQuestions = (trialDays?: number, professional = false): readonly Question[] => [
  { q: 'Can I start with Starter and upgrade later?', a: 'Yes. Choose the larger plan under Subscription & billing. During the trial you can switch at once and free of charge, and the trial still ends on the same day. On a paid plan you see the exact amount first and pay only the difference for the days left in your period; the plan then starts once the payment is confirmed. Your records stay where they are.' },
  { q: 'Can I use GoDevsFlow on my phone?', a: APP_IN_STORES
    ? 'Yes. The Android and iPhone app comes with every plan from Growth on. Starter works in the web browser, on a phone too, and does not include the app.'
    : 'Every plan works in the web browser, on a phone too. The Android and iPhone app comes with every plan from Growth on, from the day it is released; it cannot be installed yet. Starter does not include the app.' },
  { q: 'What happens when I reach a limit of my plan?', a: 'Each plan covers a number of users, branches and stock locations. At the limit, one more cannot be added. Everyone and everything you already have keeps working. You can move to a larger plan, or write to us.' },
  { q: 'Can I buy additional modules?', a: 'Some, yes. The modules on sale are listed inside the app, and what is left to add depends on your plan. You see the exact cost before you order, and the module starts once the payment is confirmed. It renews with your plan until you remove it under Subscription & billing; switching it off only hides it. Its records are never deleted.' },
  { q: 'What is in the free trial?', a: `You get ${free(trialDays)} with exactly what the plan you choose includes, and no card is needed. Everything you enter stays when you subscribe. If the trial ends first, your records are kept but cannot be opened until your subscription starts.` },
  { q: 'How do I pay?', a: ONLINE_PAYMENTS_LIVE
    ? 'Online, inside the app, under Subscription & billing. Each order becomes an invoice, which you pay through Razorpay, our payment provider. The payment is confirmed automatically, and your plan starts once it is. We never take money by ourselves: each renewal brings an invoice, and you pay it.'
    : 'Today there is nothing to pay. You can start the free trial now; paid plans are not open yet. When they open, you will pay online, inside the app, under Subscription & billing, and your plan will start once the payment is confirmed. If your trial ends before that, your records are kept, but cannot be opened until you subscribe.' },
  { q: 'Can I cancel?', a: 'Yes, under Subscription & billing. Until you cancel, your plan renews by itself and each new period brings an invoice. After you cancel, it runs until the end of the period you have paid for, and you can change your mind until then. After that your records are kept, but cannot be opened until you subscribe again.' },
  { q: 'Do you support more than one branch?', a: 'Yes. Each branch has its own stock, invoice series and staff access, and the books come together for the whole business. How many branches a plan covers stands with its price.' },
  { q: 'Can I connect other applications?', a: professional
    ? 'With Professional, your programmer can use the public API and webhooks. Every plan brings in your item list and takes out your reports as CSV files, which open in Excel. If you want us to build the link, ask us about Enterprise.'
    : 'Not directly today. You can bring in your item list and take out your reports as CSV files, which open in Excel. Growth can also import bank statements. If you need a direct link to a system you already use, ask us about Enterprise.' },
  { q: 'Can we have a dedicated installation?', a: 'It can be discussed as part of an Enterprise agreement. It is not a standard option. Tell us what you need on the Contact page.' },
];

/** The rest of the page of all questions. */
export const productQuestions: readonly Question[] = [
  { q: 'What is GoDevsFlow?', a: 'Business software that keeps billing, stock, purchases, customers, accounts and staff records together. When you save a bill, stock is updated with it, and so are the accounts if your plan has them. It is made by TeamGoDevs.' },
  { q: 'Which businesses can use it?', a: 'Any business that sells goods and wants billing, stock and customers in one place. Setups for particular trades are in preparation.' },
  { q: 'Can I adapt it to my business?', a: 'Yes. Owners and administrators can add their own fields, choose what each role may see and do, and design their bills, without programming.' },
  { q: 'What does it not do for GST?', a: 'It does not file returns, is not connected to the GST portal, and does not make e-invoices (IRN) or e-way bills. For shops under the composition scheme it makes bills of supply, but it does not work out the tax on their turnover. You can compare your purchases with the GSTR-2B file you download from the portal. The GST summary is an estimate to prepare your return with.' },
  { q: 'Do I need to install anything?', a: 'No. GoDevsFlow runs in the web browser and needs an internet connection.' },
];
export const dataQuestions: readonly Question[] = [
  { q: 'How is my data protected?', a: 'Each business is separated inside the database. Passwords are stored in a form we cannot read. Each person sees only what their role allows, and an audit log shows who changed what.' },
  { q: 'Can your support staff see my records?', a: 'Only when the owner of the business allows it, for a limited time, and then only to look, not to change. You can end it at any time.' },
  { q: 'What happens to my records if I move to a smaller plan?', a: 'Nothing is deleted. Before you move, GoDevsFlow asks you to bring users, branches and stock locations within the new limits. The unused value of the larger plan becomes credit for your next invoices.' },
  { q: 'What if I close my business account?', a: 'Closing is separate from cancelling, and it erases your records. The owner can take it back for 30 days. Download what you must keep first.' },
];
export const supportQuestions: readonly Question[] = [
  { q: 'How do I reach you?', a: 'Use the form on the Contact page at any time; you get a reference number for your enquiry. The Support page shows which other ways are open today.' },
  { q: 'I cannot sign in. What now?', a: 'If you forgot your password, choose “Forgot your password?” on the sign-in page. The owner or administrator of your business can check that your account is active. If you are the owner, write to us on the Contact page and give the email you registered with.' },
];
