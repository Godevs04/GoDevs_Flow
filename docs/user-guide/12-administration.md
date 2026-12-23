# Administration

These screens are for the owner and organisation administrators.

## Organisation settings

**Administration → Organisation** — legal name, GSTIN, PAN, address and state, logo, invoice terms, UPI ID for
QR codes, financial year, negative-stock policy and discount limits.

![Organisation settings](screenshots/boutique-settings.png)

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
the module switches on once TeamGoDevs confirms the payment. Until then the module shows the order number and
whether it is *awaiting payment* or *payment being confirmed*.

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
  warehouses. During a trial, **Subscribe** starts a paid period from today and **Try this plan instead**
  switches the trial to another plan. On a paid plan, **Upgrade** or **Switch** opens a preview before you
  confirm.
- **Upgrading** charges only the difference for the rest of the current period.
- **Downgrading** turns the unused difference into credit on your next invoice. It is refused if you have more
  users, branches or warehouses than the smaller plan allows, or if it would drop a module you are using:
  reduce them, deactivate the module, or buy it as an add-on first.
- **Cancel at period end** stops the subscription when the paid period ends. Your data is kept, and you can
  choose **Keep my subscription** before then.
- **Add-on modules** — **Remove** ends an add-on with the current period; **Keep** undoes that.

**Paying an invoice.** Invoices waiting for payment are listed under **To pay**. Press **Pay** to see the
amount and TeamGoDevs' bank account and UPI ID, with a reference to quote in the remarks. Pay by bank transfer or
UPI, then enter the UTR and the date and press **Submit payment reference**. The plan or module is switched on
once TeamGoDevs confirms the payment against its bank statement. **Pay online** (Razorpay) is shown but disabled
until online payment is set up.

**If payment is late.** A banner at the top says the payment is overdue and asks you to pay within the grace period. After the grace
period the subscription is suspended: you can still sign in and your data is safe, but paid features are paused
and show a clear "Subscription needs renewal" message. Paying the overdue invoice reactivates them.

Viewing needs *Subscription → View*; changing the plan or paying needs *Subscription → Manage*.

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
receive them. In the bell, each notification shows whether its email or WhatsApp copy was sent, is sending,
failed or was not sent.
