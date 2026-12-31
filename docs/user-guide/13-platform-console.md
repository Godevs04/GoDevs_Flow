# Platform console (TeamGoDevs)

The platform console at `/platform-admin` is for TeamGoDevs operators only. It manages tenants, plans and the
module catalogue, bills tenants for their subscriptions and keeps a register of dedicated deployments. It shows
subscription and account details. A tenant's business records can be seen only while that tenant's owner has
granted support access, and then read-only (see [Support access](#support-access)).

## Signing in

Sign-in takes your password and then a six-digit code from an authenticator app.

- **First time:** scan the QR code (or type the key), enter the code the app shows, and save the ten recovery codes.
  They are shown once. Each works once, if you lose the phone.
- **New recovery codes:** open the security dialog in the console and confirm with a code. The old ones stop working.
- **Lost phone and codes:** someone with access to the server runs `pnpm platform:mfa-reset <email>`; you then set up
  a new authenticator at the next sign-in.
- Repeated wrong passwords or codes lock the account for a while. Refused attempts are recorded in the platform log.

## Overview

Monthly recurring revenue, tenants, trials, paying customers and trials ending soon — all from subscription
records.

![Platform overview](screenshots/platform-overview.png)

## Tenants

Every organisation with its industry, plan and subscription status. Operators can suspend or reactivate a
tenant (with a reason, which is audited), change its plan or subscription, and switch individual modules on or
off for it.

![Tenants](screenshots/platform-tenants.png)

A tenant's detail page also has:

- a **Change of industry** panel with earlier changes, and **Allow one more** (with a reason, which is audited). How often a change is
  free, and what happens after that, is set under **Billing → Settings**;
- a **Billing** panel with the tenant's invoices, credit balance and marketplace orders. **Change plan
  (invoiced)** moves the tenant to another plan or billing period and raises the invoice for it. When there is something to
  pay, the plan starts only when the customer has paid the invoice online. Downgrades happen at once and become credit. Tick **Convert the trial to a paid subscription now** for a
  customer on trial; left unticked, it only switches the plan being trialled, with no charge;
- for a signed contract, such as Enterprise, a super admin enters the **Contract reference**: the plan starts at once and
  the invoice is payable on terms, also online. A plan that is not on sale can only be given this way. Setting a plan by hand in the
  **Subscription** panel makes no invoice and needs a reason. The customer sees both in their audit logs;
- a **Support access** card showing whether the tenant has an active grant, with **Open read-only support view**
  while it lasts.

## Plans and pricing

Plans with exact rupee prices per month and per year, the modules and features each includes, and limits. An
empty limit is unlimited.

A new plan is a **draft**. **Active** lets you give it to a customer. Only **Publish**, where you type the plan's
name, puts it on the website; **Take off sale** hides it again. A plan with a feature marked "not approved for
sale" cannot be published. Present customers keep the plan as it was when they chose it; **Give additions** hands
them what you have added since.

![Plans](screenshots/platform-plans.png)

## Add-ons

Extra users, branches, storage or a feature on top of a plan, paid with every period, once, or by contract. They
are created hidden and published like plans.

## Features and use of one customer

On a tenant's page: what is switched on, what is used, and add-ons. **Make an exception** changes one feature or
limit for this customer, with a reason and an end date if you like. **Give an add-on** is for contracts and makes
no invoice. **Correct use** adjusts a month's count. The customer sees each in their audit log.

## Upgrades

Totals of trials, moves between plans, and what customers looked for and did not have. No names.

## Module catalogue

Each module's version, dependencies, add-on price and lifecycle. Modules that are not yet built are kept as
drafts and cannot be published, so customers never see them as working features.

![Module catalogue](screenshots/platform-modules.png)

## Billing

**Billing** holds TeamGoDevs' subscription invoices to tenants. They are kept separate from every tenant's own
books. It has four tabs:

![Platform billing](screenshots/platform-billing.png)

- **Invoices** — every invoice with its tenant, period, due date, total and status; filter by *Payment on
  its way*, *Overdue*, *Unpaid*, *Paid* or *Void*. Invoices are numbered by financial year, for example
  `TGD/26-27/00001`. They carry GST at 18% under SAC 998315: CGST + SGST when the tenant is in TeamGoDevs'
  registered state, IGST otherwise.
- **Online payments** — what came in through Razorpay. It opens with the payments that **need attention**; the number
  stands on the tab. Other lists: *On their way*, *Failed*, *With refunds* and *All*. A note at the top says when
  customers cannot pay, or when Razorpay runs in test mode.
- **Marketplace orders** — modules and add-ons tenants have bought. They are switched on by themselves when the
  payment has arrived. **Cancel** an order with a reason; its invoice
  is voided.
- **Seller settings** — TeamGoDevs' legal name, registered state, GSTIN, PAN, address, SAC, GST rate, invoice
  prefix, payment terms and grace period. The **Billing email** also gets a mail when a payment needs a person. Only super
  admins can edit these.

Nobody can mark an invoice as paid by hand: only money that Razorpay has counts. On an invoice, **Payments** shows every
attempt and refund. **Check again** asks Razorpay at once, for example when a customer says they have paid. **Void**
cancels an unpaid invoice (super admins only). A bank transfer that was reported before online payment came can only be
closed, so that the customer can pay online.

**Payments that need attention**

| It says | What to do |
|---|---|
| The invoice was cancelled, or already paid, or the amount is wrong | Refund it in the Razorpay dashboard. The refund appears by itself and takes a full refund off the list |
| Refunded after it had started something | Decide whether access goes on; nothing is switched off by itself. Then **Mark as settled** with a note |
| The money has arrived but cannot be used yet | Read the reason. It is tried again by itself |

**Mark as settled** only takes a payment off the list. It moves no money, and customers do not see the note.

**Run renewals now** renews subscriptions whose period has ended, marks overdue invoices and suspends tenants
whose grace period has passed. The same check also runs automatically on the server, so the button is only needed
to see the result at once.

## GST rules

The rates and limits that every business works with, each with the day it begins: the rates to choose from, the rate of shoes
and clothes that follows the price, the table a new hotel starts with, and the usual rate for new items. Everybody in the
console can read them. Only super admins change them:

1. **Propose** a rule with its first day. A proposal does nothing.
2. **Approve** it with the number of the notification or Act. From its first day it counts for new bills of all businesses.
3. An approved rule can be **taken back** until the day before it begins. After that it is only followed by a newer one.

Bills already made never change, and goods returned give back the GST of their bill. Items with a fixed rate keep it: when
a rate itself is replaced, each business still changes its items. Hotels that saved a table of their own keep it.
Read the notification itself before you approve; every step is in the platform audit with your name.

## Email

What became of the emails GoDevsFlow itself sends: address confirmation, new passwords, trial and payment messages, answers
from support. Neither addresses nor texts are shown or kept.

- **Handed over** means that the mail service took the email. Whether it arrived is shown in the mail service's own console.
- **Failed** can pass: the mail service was away, or its key or allowance needs attention. The reason is next to it.
- **Refused** is final, for example because the address does not exist.
- **Send me a test** sends one email to your own staff address, once a minute at most.

The first tile counts the last 24 hours, together with the alerts businesses send to their own staff. If the server knows the
daily allowance, those alerts stop at two thirds of it, so that sign-in and payment emails still go out.

## Customer support

**Customer support** is where the team answers customers. Super admins and operators can answer; the role Support can only read.

- **Inbox**: requests and chats of all customers. Filter by status, channel, priority, category or person, or show only yours
  or those nobody has taken. **Waiting longest** comes first.
- **A conversation**: write the answer, and tick **Mark as resolved** if it is the last one. Set the status, the priority, the
  category and who works on it. **Internal notes** are for the team; the customer never sees them.
- **Calls**: calls that customers asked for. **Confirm**, **Move**, **Call is done** or **Cancel call**. The customer reads the
  reason you give for cancelling.
- **Enquiries**: messages from the website form, from people without an account. Answer by mail or phone, then set the status.
- **Report**: what is open, what came in and was resolved each week, and the median time to the first answer and to the solution.
  Nights and holidays count as well.
- **Settings** (super admins): each channel on or off, hours, holidays, booked calls and internal targets. All channels are off at
  first. Email can be switched on only when this server can send mail; until then the console says that no mail goes out.

Opening a conversation or a file, and every change, is recorded in the platform log. Customers see in their own audit log that
support answered or changed the state, without the text.

This does not open a customer's records. For that there is Support access, below.

## Support access

**Support access** lists the tenants that have granted TeamGoDevs time-limited, read-only access, with the reason,
who granted it, when it ends and how many reads so far. Without a grant no platform user can read a tenant's
business data; the server refuses the request.

![Support access grants](screenshots/platform-support.png)

While a grant is active, the read-only support view shows nine kinds of record: products, customers, suppliers,
sales invoices, goods receipts, stock balances, expenses, users and the audit log. Each screen you open is
recorded in the tenant's own audit log, which they can see. When the grant ends or the owner revokes it, access
stops at once.

## Deployments and releases

**Deployments** is the register of customers who run on their own dedicated environment.

![Dedicated deployments](screenshots/platform-deployments.png)

- **Add deployment** records the customer, environment (production, staging or UAT), the environment URL, region,
  a database host label (a name such as `pg-prod-blr-1`, not an address with a password) and the version it
  runs.
- **Record version** updates a deployment after a rollout has finished.
- **Add release** records a new version with its title, date and release notes (super admins only).

A deployment running an older version than the latest release is flagged with how many releases it is behind.
Never enter passwords, keys or other credentials here; they belong in the secrets vault.
