# Launch plan

For the business owner. State on 24 December 2026, branch `phase-6/launch`. Nothing is deployed.

## In short

- **The product is ready for a first test on real servers.** Website, registration, 14-day trial, Starter and Growth, online payment and support are built, and the automatic tests pass.
- **For now, hosting may cost nothing.** Your internal tests run on free plans, which sleep and are [not allowed for customers](../infrastructure/ZERO_COST_HOSTING_PLAN.md).
- **It is not open to the public yet.** The domain, hosting that is suitable for customers, a mailbox, the limits of the plans and a lawyer's approval are missing. Most of the next steps are yours.
- **Trial and paid start are two separate dates.** The trial can open first. Paying opens after a real test with Razorpay.

## The three steps

| Step | What people can do | What is missing |
|---|---|---|
| **1. Internal test, at no cost** | You and your team use the product with invented data | Accounts at Vercel and Render, your approval to deploy |
| **2. Public trial** | Anybody starts a 14-day trial of Starter or Growth | Step 1, domain, paid hosting or AWS credits, mailbox, file bucket, limits of the plans, legal texts, company facts, backups, monitoring, one support channel, tests on real phones and in Safari |
| **3. Paid start** | Customers pay online and keep their plan | Step 2, prices, Razorpay approval, one real payment and refund, approval of the accountant |

## Your thirteen questions

| # | Question | Answer |
|---|---|---|
| 1 | Is the website ready for visitors? | **Built, not published.** Tested in Chrome only |
| 2 | Can customers register for the trial? | **Yes in the software, not in public yet.** The plans must be published with limits first |
| 3 | Is Starter correctly enforced? | **Yes**, on the server. The amount of storage is your open decision |
| 4 | Is Growth correctly enforced? | **Yes**, in the same way |
| 5 | Is Professional completely hidden? | **Yes** on the website, in the public data and in the app. It stays in the console and the code |
| 6 | Is the Razorpay sandbox complete? | **No.** Everything is built and tested against a stand-in. The server settings on the owner's computer already hold a key and its secret; the webhook secret is missing, and nothing was sent to Razorpay yet |
| 7 | Is payment verification ready for production? | **Built, not proven.** Only Razorpay's signed message, or our own question to Razorpay, can start a plan. No real payment was made |
| 8 | Do all four support channels work? | **No channel is running.** All four are built and switched off. They need people, hours and a mailbox |
| 9 | Which Growth functions are incomplete? | On the phone: stock counts, supplier returns and payments, import, labels, transfers with batch or serial numbers. **The phone app is in no store yet**, so the website does not promise it |
| 10 | What happens after buying the domain? | [Hosting](../infrastructure/TEMPORARY_HOSTING_ARCHITECTURE.md#configuration-required), in the order given there |
| 11 | What needs a legal check? | Privacy, terms, refunds, storage of data in Singapore, how long data and logs are kept, person for complaints, tax invoice |
| 12 | What is missing for the public trial? | Numbers 1 to 10 and 31 of the [backlog](IMPLEMENTATION_BACKLOG.md) |
| 13 | What is missing for the paid start? | Numbers 11 to 15 and 32 |

## Where everything stands

**Completed**

- Website with 9 public pages, search data, enquiry form and support page
- Registration with choice of plan, email confirmation, new password
- 14-day trial, separate from paid plans; what happens when it ends
- Starter and Growth with their limits, enforced on the server
- Online payment through Razorpay, without manual bank transfer
- Support: requests, chat, booked calls, notices by email; also on the phone
- Phone: writing purchase orders, suppliers, reports for own dates
- Hosting files and guides for Vercel, Render, Neon and later AWS

**Tested**

| Test | Result |
|---|---|
| Server, on PostgreSQL 18 | 678 passed, 2 skipped on purpose |
| Phone app | 201 passed |
| Website | 86 passed |
| Shared calculations | 106 passed |
| In the browser (Chrome), against the complete product | 72 passed. Two first failed because their expectations were out of date; they were corrected and repeated |
| Server that sleeps and needs a minute to start, with a stand-in for the host, in Chrome | Passed: nobody is signed out, nothing is sent twice |
| Real Neon database: restart during sales, backup | Passed, see [Neon](../infrastructure/NEON_POSTGRESQL_SETUP.md#what-was-tested) |

**In progress**

- Checks on GitHub for this branch. The first run built the server image and started it, then failed twice: restoring uploaded files, which was a real fault, and one unsteady test. Both are corrected; the next run has to show it

**Blocked** by something outside the software

- Razorpay sandbox: the webhook secret, a check that the key is a test key, and an address that Razorpay can reach
- Real mail: mailbox and domain
- Tests on phones: devices, and an Expo build

**Requires access to outside accounts:** domain registrar, Vercel, Render, Neon, file bucket, mail, Razorpay, Apple, Google

**Requires your approval:** the [decisions](#decisions) below, merging into `main`, every deployment

**Planned**

- Professional and Enterprise functions, more trades, visitor figures, add-ons and paid use above a limit: [backlog](IMPLEMENTATION_BACKLOG.md)

## Decisions

Needed for the public trial:

1. Limits of Starter and Growth: users, branches, stock locations, storage.
2. Is it acceptable that customer data is in Singapore? Neon has no region in India.
3. Hosting for customers: about 64 US dollars a month, plus domain, mail and files, or AWS credits. **Decided on 24 December 2026: nothing is spent for now**, so this comes up again before the first customer.
4. Which support channel opens first, at which hours, and who answers?
5. How long are enquiries, support files and logs kept?
6. What happens to a trial that ends before paying is possible?

Needed for the paid start:

7. Prices. **Decided on 25 December 2026:** Starter ₹999, Growth ₹1,999 a month. The website shows them once the plans are published.
8. Which price applies at a renewal after a price change?
9. Does access end after a full refund, and who may refund?
10. May Enterprise customers pay by bank transfer? Today they cannot.
11. Mails before the end of a trial and for each invoice: suggested, not built.

The [launch checklist](GO_DEVSFLOW_LAUNCH_CHECKLIST.md) is ticked on the real addresses.

## Risks

| Risk | What reduces it |
|---|---|
| Free plans sleep, and stop when their allowance is used up | Internal tests only. A suitable plan before the first shop |
| A shop cannot bill because the service is away | Outside monitoring, a person on call, practised ways back |
| Customers lose data | Nightly copy with another provider, and a restore that was really done |
| Money is received but the plan does not start | The server asks Razorpay again by itself, and the console shows payments that need attention |
| Support is promised but nobody answers | Channels are off until a person is named |
| Something behaves differently on real phones | The [23 steps](../execution/REAL_DEVICE_TEST.md) before the stores |

## All documents

| Topic | Document |
|---|---|
| Website: use, content, search | [UX](WEBSITE_UX_AUDIT.md), [content and search](WEBSITE_CONTENT_AND_SEO_AUDIT.md) |
| Plans | [What each plan allows](PRODUCT_ENTITLEMENT_AUDIT.md) |
| Payment and trial | [Billing and trial](BILLING_AND_TRIAL_AUDIT.md), [add-ons and use](ADDON_AND_USAGE_BILLING_READINESS.md) |
| Support | [Readiness](CUSTOMER_SUPPORT_READINESS.md) |
| Domain and hosting | [Buying the domain](DOMAIN_PURCHASE_AND_SETUP_CHECKLIST.md), [hosting](../infrastructure/TEMPORARY_HOSTING_ARCHITECTURE.md), [first readiness check](DOMAIN_AND_PRODUCTION_READINESS.md) |
| Work | [Backlog](IMPLEMENTATION_BACKLOG.md), [checklist](GO_DEVSFLOW_LAUNCH_CHECKLIST.md) |
