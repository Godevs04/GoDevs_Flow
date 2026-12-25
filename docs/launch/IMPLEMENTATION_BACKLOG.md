# What is still to be done

State on 24 December 2026, after the launch work on the branch `phase-6/launch`. Numbers 31 to 34 were added later. Finished work is not listed; it is in the [launch plan](GO_DEVSFLOW_LAUNCH_MASTER_PLAN.md).

**Size** says how much changes, not how long it takes: **S** is one place, **M** is one area with server, web, phone and tests, **L** is several areas or a new part of the product. **Owner** in the last column means that only you can do or decide it.

## P0: before visitors can start a trial

| # | Task | Why it matters | Needs first | Affected | Size | Done when | Status | Workstream |
|---|---|---|---|---|---|---|---|---|
| 1 | Buy `godevsflow.com` and set its DNS records | Nothing can be reached without it | Your purchase | DNS | S | The checks in the [domain checklist](DOMAIN_PURCHASE_AND_SETUP_CHECKLIST.md) pass | Not started | Owner |
| 2 | Open Vercel and Render on their free plans and put the first version there, for internal tests. **Before customers:** plans that allow them, or AWS | The product runs only on a developer's computer today | Your approval to deploy. For customers: 1, Singapore, and about 64 US dollars a month or AWS credits | [Hosting without spending](../infrastructure/ZERO_COST_HOSTING_PLAN.md) | M | The tests in the hosting guides pass on the real addresses | Prepared and rehearsed. The database was tested on Neon; nothing is deployed | Owner, infrastructure |
| 3 | A mailbox for `hi@godevsflow.com` and an account that sends mail | New passwords, address confirmation, enquiries and support all depend on it | 1 | `SMTP_*`, `APP_PUBLIC_URL` | S | A real mail arrives in Gmail and Outlook, not in spam, and an answer comes back | Built and tested with a stand-in, no real mail sent | Owner, infrastructure |
| 4 | A place for nightly backups, and one restore from it | Customers' books must survive the loss of an account. Neon keeps 6 hours on the free plan, 7 days on Launch | 2, storage account | `scripts/db-backup.mjs`, `scripts/ops-backup.mjs` | S | A restore from the remote copy was done and logged | Built, not running anywhere | Owner, infrastructure |
| 5 | Monitoring with somebody who is told | Without it customers find a failure first | 2 | Health addresses | S | A stopped server causes a message to a named person | Addresses exist, no service chosen | Owner, infrastructure |
| 6 | Limits of Starter and Growth: users, branches, stock locations, storage | The setup refuses to publish the plans without them | Your decision | `setup/catalogue.example.json` | S | The plans are published in the console and shown on the website | Waiting | Owner |
| 7 | Privacy notice, terms and refund rules checked by a lawyer | The texts are drafts in plain words, not legal advice | Company facts in 8 | `home/legal.tsx` | S | The lawyer has approved the exact texts on the website | Waiting | Owner |
| 8 | Company facts: legal name, address, GSTIN, person for complaints | They belong on the website and on invoices | Your information | Contact page, legal texts, invoice settings | S | They are shown and correct | Waiting | Owner |
| 9 | Support: switch on the first way, with hours and a responsible person | A trial without help loses customers | 3, your decision | Console, Support settings | S | A test request was answered by the person responsible | Built, all ways off | Owner, support |
| 10 | Safari, Firefox, a real iPhone and a real Android phone on the finished address | Only Chrome was tested | 2 | Website and web app | S | The [launch checklist](GO_DEVSFLOW_LAUNCH_CHECKLIST.md) is ticked for each of them | Not started | Quality |
| 31 | A private bucket for files | Uploads would be lost at the next deployment. The planned Sevalla connection is not in the code; any S3-compatible bucket works by settings | Your account | `S3_*` settings | S | A file was uploaded, downloaded and deleted on the real server | Not started | Owner, infrastructure |
| 33 | Mail from a server on Render's free plan | The usual ports are blocked there | 3, a mail provider with another port, or sending over https | `delivery.adapters.ts`, only for the second way | S | A test mail arrives from the hosted server | Not started. Not needed on a paid plan or on AWS | Owner, infrastructure |
| 34 | Error tracking with Sentry | An account alone does nothing: the code sends nothing to it | Your approval, because error details go to one more company | Server, later website and phone | M | A test error appears there, without names or amounts of customers | Not started | Owner, infrastructure |

## P0: before a customer can pay

| # | Task | Why it matters | Needs first | Affected | Size | Done when | Status | Workstream |
|---|---|---|---|---|---|---|---|---|
| 11 | Razorpay test account and test keys | Payment was tested against a stand-in only | Your account | API settings | S | The sandbox list in [Billing and trial](BILLING_AND_TRIAL_AUDIT.md) is done: success, failure, cancelled, late, refund, repeated message | A key and its secret are in the owner's local settings; the webhook secret is missing | Owner, payments |
| 12 | Razorpay approval of the business and live keys | No real money without it | 1, 7, 8 | API settings | S | One real payment and its refund | Waiting | Owner, payments |
| 13 | Publish Starter and Growth | Prices are decided: ₹999 and ₹1,999 a month. On the live database Growth still has ₹2,499 | 6, seller details (14a) | Console | S | Published in the console | Waiting | Owner |
| 14 | Rules: price at renewal, effect of a refund, trial ending before payment is open | The program follows them; today it uses the price of the day and leaves access after a refund to a person | Your decision | `billing.service.ts`, terms | S | Decided, and the terms say the same | Waiting | Owner, payments |
| 14a | Real seller details: legal name, address, email, and GSTIN or a GST rate of 0 | The live database holds a made-up company with a made-up GSTIN. The server refuses to publish a plan or take real money until this is corrected | 8 | Console, Billing, Seller settings | S | The console shows no warning under Online payments | Waiting | Owner |
| 15 | Invoice of TeamGoDevs checked by your accountant | It is a tax document | 8 | `saas-invoice.tsx`, numbering | S | Accepted in writing | Waiting | Owner |
| 32 | Closing a business also cancels its subscription | Otherwise a renewal invoice can still be made in the 30 days before erasing | Your approval | Billing | S | Done, with a test | Not started. The mails before a trial ends and for each invoice are built | Payments |

## P1: soon after the start

| # | Task | Why it matters | Needs first | Affected | Size | Done when | Status | Workstream |
|---|---|---|---|---|---|---|---|---|
| 16 | The 23 steps on real phones, and an Android build | Growth includes the app; it has only run in an iPhone simulator | Phones, Expo account | `apps/mobile` | M | [Device test](../execution/REAL_DEVICE_TEST.md) filled in for both | Not started | Mobile |
| 17 | App Store and Google Play | Customers cannot install the app otherwise. Until then Growth must not promise it | 16, both store accounts | `apps/mobile`, store texts | M | Both apps can be installed by a customer | Prepared | Owner, mobile |
| 18 | Pilots: one or two shops for each of the three trades | Trades are advertised only after them | 2 | Industry packs | M | [Pilot checklist](../execution/PILOT_RECRUITMENT_CHECKLIST.md) filled in with real shops | Looking for shops | Owner |
| 19 | Phone: stock counts, returns to suppliers, paying suppliers, transfers of items with batch or serial number | The remaining difference to the web in daily stock work | None | `apps/mobile`, stock and purchasing | M | Same result as on the web, with tests | Not started | Mobile |
| 20 | Phone: import of items and label printing | Rare on a phone, but asked for by shops without a computer | A printer decision | `apps/mobile` | M | Decided whether it is needed; if so, built | To be decided | Mobile |
| 21 | Mail at 80 % and 100 % of a limit | Nobody should first learn of a limit when refused | 3 | Entitlements, mail | S | One mail at each step, no repetition | Not started | Payments |
| 22 | Extra room after an add-on ends | Today the extra users keep working without payment | Before add-ons are sold | `dropScheduledAddons` | M | At the end of the period the add-on is billed or the customer chooses who stays | Not started | Payments |
| 23 | Figures about visitors | You cannot see today how many visitors start a trial | Your decision, see below | Website, API, privacy notice | M | See below | Proposed | Website |
| 24 | How long enquiries and support files are kept, and their deletion | A promise in the privacy notice needs a rule behind it | Your decision | Support | S | Old ones are deleted by themselves | Not started | Support |

**About 23.** Nothing on the website counts visitors today, and no analytics service is connected. Registrations, trials, payments, enquiries and support requests can already be counted from the product's own records. What is missing is the step before: visits of the homepage, views of the plans, and clicks on "Start free trial". Proposal: count these three on our own server, as daily totals without a cookie, an address or a person. Nothing would go to another company, and it costs nothing extra. A paid or foreign service was not added, because it needs your approval and a consent banner may be required.

## P2: Professional, internal only

Professional is not shown anywhere and cannot be bought. Its parts stay in the code.

| # | Task | Why it matters | Needs first | Affected | Size | Done when | Status | Workstream |
|---|---|---|---|---|---|---|---|---|
| 25 | Outside security check of the public API, and one pilot customer | Released on 25 December 2026 and in no published plan yet: [what is ready](../saas-packaging/PROFESSIONAL_AND_ENTERPRISE_READINESS.md) | A developer outside the team | `modules/integrations` | M | The check is done, and an outside developer has connected something | Released, not checked from outside | Integrations |
| 26 | Several trades in one account | Larger businesses have more than one | 18 | Industry packs, entitlements | L | Two trades work side by side without mixing their items and reports | Not started | Product |
| 27 | Sign-in through a company account, finer rights | Asked for by larger businesses | Customer demand | `modules/core` | L | To be specified | Not started | Product |

## P3: Enterprise

| # | Task | Why it matters | Needs first | Affected | Size | Done when | Status | Workstream |
|---|---|---|---|---|---|---|---|---|
| 28 | List of what the team really delivers by contract | The website promises only a conversation today | Your decision | Website, contracts | S | The list is approved and the website says the same | Waiting | Owner |
| 29 | A server for one customer | Asked for by some, and not built as a product | A real customer | Infrastructure | L | One was set up, updated and restored with a written procedure | Not started | Infrastructure |
| 30 | Agreed answer times | Must not be promised without people and measurement | Several months of support figures | Support | M | Measured for three months before the first promise | Not started | Support |

## P4: later, only looked at

Not to be started without a separate decision: AI assistant, reading bills from photos, SMS, charging for use above an amount, own brand for resellers, customer portals, a marketplace for other developers, item details from a product service (GS1 DataKart or a commercial one), languages other than English.

## Small technical points

- When two people change the same purchase order in the same moment, the later one wins. The phone checks just before saving; the server should check as well.
- After a lost reply, adding a supplier twice is possible. Items, orders, sales and receipts are protected.
- Emptying an optional field is now really saved for customers and suppliers. Other records, such as patients or projects, should be checked for the same fault.
- The first page view on a slow phone loads about 600 KB. Good enough to start; smaller is better.
- The strict content rules of the website only report at present. Switch them on after some weeks without a report that matters.
- Fields in the forms are about 39 px high on phones; 44 is comfortable.
- Files that customers send to support are checked for their type, not for viruses.
- Mail that customers send to the support address does not become a request in the console.
