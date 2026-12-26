/**
 * Every email GoDevsFlow itself sends, in one place: what it says, and which event it belongs to. How it looks is decided
 * in customization/mail-layout.ts. Nothing here names a price, a guarantee or a promise that the product does not keep.
 */
import type { MailTone, OutgoingMessage } from '../customization/delivery.adapters';

export type MailTemplate =
  | 'verify_email' | 'reset_password' | 'password_changed' | 'account_locked' | 'closure_scheduled' | 'closure_cancelled'
  | 'welcome' | 'trial_ending' | 'trial_ended' | 'plan_started'
  | 'invoice_issued' | 'invoice_overdue' | 'subscription_suspended' | 'subscription_ended'
  | 'payment_received' | 'payment_failed' | 'payment_unused' | 'payment_refunded'
  | 'support_answered' | 'support_call' | 'staff_notice' | 'staff_billing' | 'test';

export interface SystemMail extends OutgoingMessage {
  template: MailTemplate;
  /** Names the event, so that it is told once however often it is noticed. */
  dedupeKey?: string;
  /** Nobody has shown yet that the address is theirs: a stranger may have typed it in. Such mails have a small allowance of their own. */
  unconfirmed?: boolean;
  /** Whom it is about, for the record. */
  organizationId?: string;
  userId?: string;
}

const NEVER_ASKED = 'GoDevsFlow never asks for your password or a sign-in code by email.';
const ACCOUNT = { label: 'Account security', note: NEVER_ASKED };

/** What stands above the title, its colour, and the remark at the end. */
export const LOOKS: Record<MailTemplate, { label: string; tone?: MailTone; note?: string }> = {
  verify_email: ACCOUNT, reset_password: ACCOUNT, password_changed: ACCOUNT, account_locked: { ...ACCOUNT, tone: 'attention' },
  closure_scheduled: { ...ACCOUNT, label: 'Your business', tone: 'attention' }, closure_cancelled: { label: 'Your business' },
  welcome: { label: 'Welcome' }, trial_ending: { label: 'Free trial', tone: 'attention' }, trial_ended: { label: 'Free trial', tone: 'attention' }, plan_started: { label: 'Subscription' },
  invoice_issued: { label: 'Invoice' }, invoice_overdue: { label: 'Invoice overdue', tone: 'attention' }, subscription_suspended: { label: 'Subscription', tone: 'problem' }, subscription_ended: { label: 'Subscription' },
  payment_received: { label: 'Payment received' }, payment_failed: { label: 'Payment failed', tone: 'problem' }, payment_unused: { label: 'Payment', tone: 'attention' }, payment_refunded: { label: 'Refund' },
  support_answered: { label: 'Support' }, support_call: { label: 'Support' }, staff_notice: { label: 'Staff' }, staff_billing: { label: 'Staff billing', tone: 'attention' }, test: { label: 'Test message' },
};

const BILLING = '/app/subscription';
export const mailDate = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
const say = (...paragraphs: (string | false | null | undefined)[]) => paragraphs.filter(Boolean).join('\n\n');

/** For events that are told once a day at most. */
const today = () => new Date().toISOString().slice(0, 10);

// ---- account ------------------------------------------------------------------

export const verifyEmailMail = (link: string): SystemMail => ({
  template: 'verify_email', unconfirmed: true, title: 'Confirm your email address for GoDevsFlow', link, button: 'Confirm address',
  body: say('Please confirm that this is your email address, so that we can reach you about your account.', 'The link works for 3 days. If you did not register with GoDevsFlow, ignore this message.'),
});

export const resetPasswordMail = (link: string, business: string | null): SystemMail => ({
  template: 'reset_password', title: 'Choose a new GoDevsFlow password', link, button: 'Choose a new password',
  body: say(`Someone asked for a new password for your account${business ? ` at ${business}` : ''}.`, 'The link works once, for 1 hour. If it was not you, ignore this message: your password stays as it is.'),
});

export const passwordChangedMail = (): SystemMail => ({
  template: 'password_changed', title: 'Your GoDevsFlow password was changed',
  body: say('Your password was just changed and all devices were signed out.', 'If it was not you, ask for a new password at once from the sign-in page and tell us.'),
});

export const accountLockedMail = (userId: string): SystemMail => ({
  template: 'account_locked', dedupeKey: `locked:${userId}:${today()}`, title: 'Sign-in to your GoDevsFlow account was paused',
  body: say('Somebody entered a wrong password for your account five times, so signing in is paused for 15 minutes.', 'If it was you, wait and try again, or ask for a new password on the sign-in page. If it was not you, your password was not guessed; choose a new one if you use it anywhere else.'),
});

export const closureScheduledMail = (organizationId: string, reference: string, due: Date): SystemMail => ({
  template: 'closure_scheduled', dedupeKey: `closure:${organizationId}:${today()}`, title: 'Your business on GoDevsFlow will be closed', link: '/app', button: 'Open GoDevsFlow',
  facts: [['Reference', reference], ['Data erased after', mailDate(due)]],
  body: say(`You asked us to close your business (${reference}). Its data will be erased after ${mailDate(due)}.`, 'Until then you can still cancel this in the app. If it was not you, sign in, cancel it and change your password.'),
});

export const closureCancelledMail = (organizationId: string): SystemMail => ({
  template: 'closure_cancelled', dedupeKey: `closure-off:${organizationId}:${today()}`, title: 'The closure of your business was cancelled',
  body: 'Your business on GoDevsFlow stays open and nothing is erased.',
});

// ---- trial and plan -------------------------------------------------------------

export const welcomeMail = (userId: string, trial: { plan: string; ends: Date } | null): SystemMail => ({
  template: 'welcome', dedupeKey: `welcome:${userId}`, title: 'Welcome to GoDevsFlow', link: '/app', button: 'Open GoDevsFlow',
  ...(trial ? { facts: [['Plan', `${trial.plan} (free trial)`], ['Trial runs until', mailDate(trial.ends)]] } : {}),
  body: say(
    'Thank you for confirming your address. Your business is ready.',
    trial && `Your free trial of the ${trial.plan} plan runs until ${mailDate(trial.ends)}. No payment details are needed, and it ends by itself.`,
    'A good start: add your items, then make a first sale.',
  ),
});

export const trialEndingMail = (key: string, days: 1 | 3, ends: Date): SystemMail => ({
  template: 'trial_ending', dedupeKey: `trial-${days}:${key}`, title: `Your GoDevsFlow trial ends on ${mailDate(ends)}`, link: BILLING, button: 'See plans',
  body: say('To go on without a break, choose a plan under Subscription & billing.', 'If you do nothing, the trial ends by itself and nothing is charged. Your records are kept, but cannot be opened until you subscribe.'),
});

export const trialEndedMail = (key: string): SystemMail => ({
  template: 'trial_ended', dedupeKey: `trial-end:${key}`, title: 'Your GoDevsFlow trial has ended', link: BILLING, button: 'Choose a plan',
  body: say('Nothing was charged. Your records are kept, but cannot be opened until you subscribe.', 'To go on where you stopped, choose a plan under Subscription & billing.'),
});

export const planStartedMail = (key: string, plan: string, until: Date): SystemMail => ({
  template: 'plan_started', dedupeKey: `plan:${key}`, title: `Your ${plan} plan is active`, link: BILLING, button: 'See your subscription',
  facts: [['Plan', plan], ['Present period ends', mailDate(until)]],
  body: `Your business now runs on the ${plan} plan. The present period ends on ${mailDate(until)}.`,
});

// ---- invoices and payments ----------------------------------------------------------

const invoiceLink = (id: string) => `${BILLING}/invoices/${id}`;
interface InvoiceRef { id: string; number: string }

export const invoiceIssuedMail = (inv: InvoiceRef, amount: string, due: Date): SystemMail => ({
  template: 'invoice_issued', dedupeKey: `invoice:${inv.id}`, title: `Invoice ${inv.number} for your subscription`, link: invoiceLink(inv.id), button: 'See and pay',
  amount: { label: 'Amount to pay', value: amount }, facts: [['Invoice', inv.number], ['Pay by', mailDate(due)]],
  body: `A new period of your GoDevsFlow subscription has begun. Please pay ${amount} by ${mailDate(due)}. Nothing is taken from your account by itself.`,
});

export const invoiceOverdueMail = (inv: InvoiceRef, until: Date): SystemMail => ({
  template: 'invoice_overdue', dedupeKey: `overdue:${inv.id}`, title: `Invoice ${inv.number} is overdue`, link: invoiceLink(inv.id), button: 'See and pay',
  facts: [['Invoice', inv.number], ['Pay by', mailDate(until)]],
  body: `Please pay it by ${mailDate(until)}. After that your subscription is suspended until it is paid. Your data is kept.`,
});

export const suspendedMail = (inv: InvoiceRef): SystemMail => ({
  template: 'subscription_suspended', dedupeKey: `suspended:${inv.id}`, title: 'Your GoDevsFlow subscription is suspended', link: invoiceLink(inv.id), button: 'See and pay',
  body: `Invoice ${inv.number} was not paid in time. Your data is kept, and paying the invoice opens your account again.`,
});

export const subscriptionEndedMail = (key: string): SystemMail => ({
  template: 'subscription_ended', dedupeKey: `ended:${key}`, title: 'Your GoDevsFlow subscription has ended', link: BILLING, button: 'Subscribe again',
  body: 'It ended at the close of the paid period, as you asked. Your data is kept, and you can subscribe again at any time.',
});

export const paymentReceivedMail = (inv: InvoiceRef, amount: string): SystemMail => ({
  template: 'payment_received', dedupeKey: `paid:${inv.id}`, title: `Payment received for invoice ${inv.number}`, link: invoiceLink(inv.id), button: 'See the invoice',
  amount: { label: 'Amount received', value: amount }, facts: [['Invoice', inv.number]],
  body: `Thank you. We received ${amount} for invoice ${inv.number}. The invoice and your present plan are under Subscription & billing.`,
});

export const paymentFailedMail = (inv: InvoiceRef, amount: string, orderId: string): SystemMail => ({
  template: 'payment_failed', dedupeKey: `payment-failed:${orderId}`, title: `Your payment for invoice ${inv.number} did not go through`, link: invoiceLink(inv.id), button: 'See the invoice',
  amount: { label: 'Amount not paid', value: amount }, facts: [['Invoice', inv.number]],
  body: `The payment of ${amount} for invoice ${inv.number} failed, and the invoice is still open. You can pay it again under Subscription & billing. If money has left your account, your bank gives it back by itself; you need not do anything.`,
});

export const paymentUnusedMail = (inv: InvoiceRef, amount: string, why: string, paymentId: string): SystemMail => ({
  template: 'payment_unused', dedupeKey: `unused:${paymentId}`, title: `Your payment for invoice ${inv.number}`, link: invoiceLink(inv.id), button: 'See the invoice',
  amount: { label: 'Amount received', value: amount }, facts: [['Invoice', inv.number]],
  body: `We received ${amount} for invoice ${inv.number}, but could not use it, because ${why}. Our team looks at the refund. You need not do anything.`,
});

export const refundMail = (inv: InvoiceRef, amount: string): SystemMail => ({
  template: 'payment_refunded', title: `Refund for invoice ${inv.number}`, link: invoiceLink(inv.id), button: 'See the invoice',
  amount: { label: 'Amount refunded', value: amount }, facts: [['Invoice', inv.number]],
  body: `${amount} of your payment for invoice ${inv.number} was refunded. It goes to the account you paid from; your bank may need some days to show it.`,
});

// ---- support, our own team ------------------------------------------------------------

export const supportAnsweredMail = (number: string, link: string): SystemMail => ({
  template: 'support_answered', title: `GoDevsFlow support answered ${number}`, link, button: 'Read the answer',
  body: `There is an answer to your request ${number}. Sign in to read it. Please do not reply to this message.`,
});

export const supportCallMail = (what: string, body: string): SystemMail => ({
  template: 'support_call', title: `Your call with GoDevsFlow support ${what}`, body, link: '/app/help', button: 'See the call',
});

/** To TeamGoDevs, about money that needs a person. */
export const billingStaffMail = (title: string, body: string): SystemMail => ({ template: 'staff_billing', title, body, link: '/platform-admin/billing', button: 'Open the console' });

/** To TeamGoDevs. The name of the business is left out: it is about to be erased. */
export const closureReadyMail = (reference: string, due: Date): SystemMail => ({
  template: 'staff_billing', dedupeKey: `closure-ready:${reference}`, title: `A closed business is ready to be erased: ${reference}`, link: '/platform-admin/tenants', button: 'Open the console',
  body: `Its 30 days ended on ${mailDate(due)}. Erase its records with the command accounts:purge, as docs/release/12-PRIVACY-DATA-INVENTORY.md describes. The privacy notice promises this to the owner.`,
});

/** To TeamGoDevs. Nothing a customer typed goes into it. */
export const staffMail = (title: string, body: string, link: string): SystemMail => ({ template: 'staff_notice', title, body, link, button: 'Open the console' });

export const testMail = (): SystemMail => ({
  template: 'test', title: 'GoDevsFlow can send email', link: '/platform-admin/email', button: 'Open the console',
  body: 'This is the test message you asked for in the console. If you can read it, sending works.',
});
