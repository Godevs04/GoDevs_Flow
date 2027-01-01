# Administration

These screens are for the owner and organisation administrators.

## Organisation settings

**Administration → Organisation** — legal name, GSTIN, PAN, address and state, logo, invoice terms, UPI ID for
QR codes, financial year, negative-stock policy and discount limits.

![Organisation settings](screenshots/boutique-settings.png)

**GSTIN and GST.** Enter the GSTIN only when the business is registered for GST. It decides how you bill:

| | With a GSTIN | Without a GSTIN |
|---|---|---|
| GST on bills, quotations and the online shop | Worked out from the GST rate of each item | None. An item sells at its selling price |
| Heading of the bill | Tax invoice | Invoice |
| GST rate and HSN on your items | Used | Kept, for the day you register |

- A branch with its own GSTIN uses that one. A branch without one uses the organisation's.
- Bills already made never change. Goods returned from an old bill give back the GST that the bill carried.
- To end a registration, empty the GSTIN here and save.
- **When you change the GSTIN**, or the scheme, the page asks from which day that counts, today at the latest. If the old entry was
  only mistyped, tick **The old entry was a mistake**. **GSTIN over time** below then shows which number counted when.
- A bill keeps the GSTIN it was made with, also when you print it again later. Bills from before January 2027 did not
  store it: they show today's GSTIN.
- For the GST on a supplier's bill, the date of that bill decides. If you were registered on that day, it is a credit; otherwise it is part of the cost.
- **GST scheme.** Under the GSTIN you choose how your business works with GST. It counts for all branches:

| Scheme | Your bills | GST you pay |
|---|---|---|
| Regular | Tax invoice with GST | Kept apart from the cost |
| Regular, at a rate without credit (restaurant, salon, hotel rooms at 5%) | Tax invoice with GST | Part of the cost. On a purchase of goods that you sell on as they are, tick **Only goods that I sell on as they are**; that GST is kept as credit |
| Composition scheme | **Bill of supply** without GST, with the words the law asks for | Part of the cost |

- Before the composition scheme is saved you confirm its conditions: it holds for every registration under your PAN, your turnover is within the limit, you sell nothing to other states, and you have sent form CMP-02. Every branch needs its street and city, because the bill shows them.
- Under composition the app refuses a bill, order or quotation for a customer with an address in another state, because the law does not allow that sale. What is done in your shop, such as a meal, a room, a treatment or a haircut, may be billed to such a guest. It also refuses to send stock to your own branch in another state.
- **You still have to pay tax on your turnover yourself:** form CMP-08 by the 18th after each quarter, and GSTR-4 by 30 June. The app does not work the amount out. **Money → Financial statements → GST summary** shows the total of your bills of supply.
- The law also wants the words "composition taxable person" on the signboard of every shop.
- Changing the scheme can change the GST credit on the stock you have (forms ITC-01 and ITC-03). The app does not work that out. Ask your accountant first.

## Branches and stock locations

**Administration → Branches & warehouses** — each branch you trade from, with its GSTIN and address, and the
stock locations under it (shop floor, store room, godown, kitchen). Your plan decides how many branches you may
add.

![Branches](screenshots/boutique-branches.png)

## Users

**Administration → Users** — add staff with their work email and a first password, give each a role, and limit
them to one or more branches. Disabling a user signs them out everywhere immediately.
When your plan's number of users is reached, you can neither add a user nor switch a disabled one on again.

![Users](screenshots/boutique-users.png)

## Roles and permissions

**Administration → Roles** — ready-made roles (Owner, Branch manager, Accountant, Cashier, Store
manager, Kitchen manager, HR manager, Employee self-service and others; industry packs add their own), and any custom roles you create. Each role is a grid of
permissions by module and action: view, create, edit, delete, approve, export, print, refund, void, configure.
Permissions are checked by the server on every request; hiding a button is never the only protection.

![Roles](screenshots/boutique-roles.png)

## Change of industry

The **owner** can change the kind of business under **Administration → Organisation → Change industry**. Choose the new one to see what
would be switched on and off, which words change, and which records you keep. Nothing changes until you confirm.

- During the trial you can change as often as you like. After it, once every 12 months. For more, ask TeamGoDevs.
- Bills, stock, accounts and customers are never changed or deleted. Records of a module that is switched off return when you switch it
  on again.
- Open work in a module that would be switched off, such as an unfinished job, stops the change until it is finished.

## Modules

**Administration → Modules** lists the modules released by TeamGoDevs, whether each is in your plan, and
whether it is active. Activating checks that the modules it depends on are active; deactivating hides a module
but keeps all its records.

![Modules](screenshots/saas-modules.png)

A module that is not in your plan shows its add-on price and a **Buy** button. The **Buy** dialog lists any
modules it depends on (they are added to the same order automatically), the prorated price for the rest of this
period and the total with GST. **Place order** raises an invoice that you pay from **Subscription & billing**;
the module switches on as soon as your online payment has arrived. Until then the module shows the order number and
whether it is *awaiting payment* or *payment on its way*.

![Modules](screenshots/boutique-modules.png)

## Audit log

**Administration → Audit log** records sign-ins (including failed ones), role and permission changes, voids,
refunds, stock adjustments, payroll approval, module changes and settings changes: who, when, from where, and
what changed. When TeamGoDevs support looks at your data under a support grant (see below), each view is listed
with the support person's name followed by "(TeamGoDevs support)".

![Audit log](screenshots/boutique-audit.png)

## Subscription and billing

**Administration → Subscription & billing** shows your GoDevsFlow plan, add-ons and the invoices TeamGoDevs
sends you. These invoices are for your subscription; they are not part of your own books.

![Subscription and billing](screenshots/saas-subscription.png)

- **Plans** — switch between **Monthly** and **Annual** to see each plan's price, users, branches and
  warehouses. During a trial, **Subscribe** makes the invoice for a paid plan and **Try this plan instead**
  switches the trial to another plan. On a paid plan, **Upgrade** or **Switch** opens a preview before you
  confirm.
- **A plan that costs something starts when your payment has arrived.** Until then your trial or present
  plan goes on unchanged, and a note at the top says what is waiting. The paid month or year is counted from that
  day. **Withdraw** ends the request, as long as no payment is on its way.
- **Upgrading** charges only the difference for the rest of the current period. Days that pass before the payment
  arrives come back as credit.
- **Downgrading** happens at once and turns the unused difference into credit on your next invoice. The preview says what you gain,
  what you lose and what is in the way: too many users, branches or stock locations, open purchase orders,
  open sales orders, approval workflows still switched on, or a module in use. You clear these yourself; nothing is removed for
  you, and your records stay.
- **What you use** — users, branches, stock locations and files against your plan, and this month's workflow
  runs and messages. What you have goes on working when a limit is full; only adding more stops.
- **Extra capacity and features** — when TeamGoDevs offers them, add more users or space without changing the
  plan. An add-on starts once the payment has arrived. **Remove** ends it with the paid period.
- **The phone app** needs a plan that includes it, such as Growth. On another plan the app says so after
  signing in; the website works as before.
- **Cancel at period end** stops the subscription when the paid period ends. Your data is kept, and you can
  choose **Keep my subscription** before then.
- **Add-on modules** — **Remove** ends an add-on with the current period; **Keep** undoes that.

**Paying an invoice.** Invoices waiting for payment are listed under **To pay**. Press **Pay online**: the secure
window of Razorpay opens, where you pay by UPI, card or netbanking. GoDevsFlow never sees your card. Bank transfers
are not accepted. Then the page says one of these:

- **Payment received** — the plan, module or add-on is switched on.
- **Your payment is on its way** — your bank needs longer. Do not pay again. It is marked paid by itself, and you may
  close the page.
- **The payment did not go through** — nothing was started. Press **Try again**. If money has left your account, your
  bank gives it back.
- **You closed the payment window** — the invoice stays open.
- **Your payment needs a look** — the money arrived, but the invoice was cancelled or paid already. Our team has been
  told and looks at the refund.

If **Pay online** cannot be pressed, online payment is not available yet; nothing is charged. **Payments** lists every
payment and refund. A mail about payments and refunds goes to your business's email address, or else to the owner.

**Renewals** make a new invoice for each period, which you pay the same way. Nothing is taken from your account by itself.

**If payment is late.** A banner at the top says the payment is overdue and asks you to pay within the grace period. After the grace
period the subscription is suspended: you can still sign in and your data is safe, but paid features are paused
and show a clear "Subscription needs renewal" message. Paying the overdue invoice reactivates them.

Viewing needs *Subscription → View*; changing the plan or paying needs *Subscription → Manage*.

## API and webhooks

Shown only to the owner, and only when the plan includes it. It is not on general sale yet.
**Settings → API and webhooks** lets your website and other systems read customers, items, stock, bills and
payments, add customers, and be told when something happens.

- **API keys** — make one for each system, choose what it may do and which branches it sees. The key is shown
  once. **Replace** gives a new key and leaves the old one working for 24 hours; **Revoke** ends it at once.
- **Webhooks** — the address of your system and the events it wants. **Messages** shows what was sent, and
  **Send again** repeats one.
- **Requests** — what was asked in the last 30 days, and what was refused.
- **How to use it** — addresses and examples for your developer.

## Support access

TeamGoDevs cannot see your business records unless you allow it. **Administration → Support access** is where
the owner grants that permission when you ask support for help.

![Support access](screenshots/support-support-access.png)

1. Choose **For how long** (1 to 72 hours) and write a **Reason** saying what support should look at.
2. Press **Grant read-only access**.

Only the organisation owner can grant access, and only one grant can be open at a time. Support can only view
records, never create, change or delete them. Access ends automatically; press **Revoke now** to end it
earlier. The **History** table lists every grant with how many views it had, and each view is in the audit log.

## Notification rules and outside delivery

Notification rules are set under **Customisation → Notifications** (see
[Customisation](22-customisation.md#notifications)). In-app notifications always work. Email and WhatsApp are
marked **not set up** until TeamGoDevs configures a provider on the server; until then those deliveries are
recorded as skipped and nothing is sent. People need an email address or mobile number on their user profile to
receive them. Email goes only to people who have confirmed their address: the app asks them as soon as the first
alert was held back for that reason, on the web at the top of the page and on the phone under Profile. In the bell, each notification shows whether its email or WhatsApp copy was sent, is sending,
failed or was not sent.
