# Final production review

25 and 26 December 2026. For the owner. Branch `phase-6/launch`.

**Verified** means it was read or tested on that day. **Assumed** and **recommended** are marked. The live system was only read. Nothing was deployed, published, bought or changed there.

## 1. Executive summary

- The website and the API are live and answer. The main work of a shop (billing, stock, buying, money, staff) works and is covered by tests.
- **Nobody can start a trial or buy today.** No plan is published on the live system.
- **Real payments cannot be switched on yet.** There is no Razorpay business account connected, and the seller on live is still an invented company with an invented GSTIN.
- Growth is ₹1,999 in the code and still ₹2,499 on live. A database change must go first, so that existing subscriptions keep their price.
- **There is no scheduled backup.** Backups are made by hand. One was restored and compared; every table matched.
- Recommendation: before the first paying customer, use paid Render and paid Neon. Move to AWS when the credits arrive.

## 2. Architecture and AWS

| Part | Where (verified) |
|---|---|
| Website | Vercel |
| API | Render Free, Singapore, one instance |
| Database | Neon Free, Singapore, PostgreSQL 18 |
| Files | Sevalla R2, delivered through the API |
| Mail | Brevo |
| Payments | Razorpay, switched off |
| Redis | Not used. Not needed with one instance |

**Recommended for AWS:** one EC2 server for the API with Nginx in front, only ports 80 and 443 open. Neon, files, mail and the website stay where they are. The database port is never public. Diagrams, steps, going back and risks are in the [AWS plan](../infrastructure/AWS_MIGRATION_PLAN.md).

- **Now:** nothing on AWS. No account was opened.
- **Later:** a move of the database, more than one instance, and Redis, when the load asks for it.

## 3. GST and invoices

- TeamGoDevs is not registered for GST. In the code the GSTIN is empty, GST is 0 % and the document is called an invoice, not a tax invoice. Tested.
- The website adds "plus GST" to prices only when a GSTIN is set. Tested.
- **Live is not corrected yet:** the seller there is the demo company with an invented GSTIN and 18 %. Four demo invoices carry it. Posted invoices cannot be edited; they belong to demo shops.
- The GST that customers put on their own bills is a separate thing and works. Their accountant checks before filing.

## 4. Starter and Growth

| | Starter | Growth |
|---|---|---|
| Month / year | ₹999 / ₹9,990 | ₹1,999 / ₹19,990 |
| People, branches, stock locations | 3 / 1 / 2 | 15 / 5 / 10 |
| Where | Web | Web, Android, iPhone |
| Limits enforced by the server | Yes, tested | Yes, tested |
| Price on live | Right | **Still ₹2,499 / ₹24,990** |
| Published on live | **No** | **No** |

Existing subscriptions keep the price they agreed to. This needs the database change `20261230090000_agreed_prices` **before** the price changes. It was tried on an empty database and on a restored copy of live: Growth customers there kept ₹2,499.

## 5. Professional

Hidden on the website, at sign-up and among the upgrades. Tested. The internal price is ₹3,999 a month and ₹39,990 a year. The number of users, branches and stock locations is not decided, so the plan cannot be created yet. See [what is ready](../saas-packaging/PROFESSIONAL_AND_ENTERPRISE_READINESS.md).

## 6. Features

| Feature | State |
|---|---|
| Billing counter, returns, credit, offers, held bills | Implemented and tested |
| Items, stock, transfers, counts, batches, reorder list | Implemented and tested |
| Suppliers, orders, approvals, goods receipts | Implemented and tested |
| Cash registers, expenses, accounts, GST summary | Implemented and tested |
| Staff, roles, attendance, leave, payroll, projects | Implemented and tested |
| Several branches, record of changes, two-step sign-in | Implemented and tested |
| Trial, plans, limits, upgrades | Implemented and tested |
| Mail | Implemented and tested. Live: 3 sent, 2 failed earlier |
| Phone app | Implemented, not fully tested. The test list on real phones is not complete |
| Online payment | Implemented, not fully tested. Only against a stand-in, never a real Razorpay account |
| Public API and webhooks | Implemented and tested. An outside security check is recommended before the first customer |
| Setups for 18 trades | Implemented, not fully tested. Tests pass; no real pilot shop yet, so not advertised |
| Renewal | Partially implemented. The customer pays each invoice; no automatic charge |
| Customer and supplier portal, advanced reports and automation, more than one trade, SMS, AI, reading bills from photos, own branding, dedicated installation, priority support | Not implemented. The server refuses to switch them on |
| Real payments, Professional, app store badges | Disabled intentionally |

## 7. Razorpay

**Works with the stand-in:** order, signature check, webhook, the same message twice, refund, later matching of payments.

**Missing before real payments:**

1. A Razorpay business account, approved.
2. The real seller name, address and mail on live.
3. Live keys and webhook secret, typed by the owner into Render. Never into the code.
4. The webhook `https://api.godevsflow.com/api/v1/webhooks/razorpay`.
5. One real payment and one real refund.

**Not handled by the system:** chargebacks. Access does not end by itself after a refund, and closing a business does not cancel its subscription. Until this is built, do these by hand.

## 8. Security and backups

**Verified:** customers are kept apart by row-level security on 266 of 282 tables. Three tables with a business number have no such rule: sessions, the platform's record of changes, and dedicated installations. They are read only by the server's own code. Sign-in and sign-up are limited in speed. Files need a permission. No key or environment file was ever committed. The package check shows 6 moderate and no high findings. No live account uses the public demo password.

**To do:**

| What | Why |
|---|---|
| Switch off two demo staff accounts on live, one with full rights | No two-step sign-in. They were never used |
| Measure `TRUST_PROXY` again | It was 2 when measured. A wrong value makes the speed limits count wrong addresses |
| Make the website's content rule strict | It only reports today |
| Schedule a daily backup outside Neon | Today a backup exists only when somebody makes one |
| Make the repository private again | It is public for the free Vercel plan |

**Backup test:** the live backup of 25 December 2026, 02:53 UTC was restored on this computer. Every table matched. See [database backups](../execution/DATABASE_BACKUPS.md).

**A mistake to know about:** on 25 December a test ran against the owner's local development database, not against a test database. Two additions, `system_mails` and `agreed_prices`, were applied there without a backup first. Nothing was deleted, and live was checked and is untouched. A backup was then made and verified.

## 9. Website and phone app

- **Website:** the pages answer. `/pricing` and `/questions` give "not found"; prices are on the home page. No invented customers, numbers or awards were found.
- **Vercel:** the free plan is meant for non-commercial use. Check the terms before you sell (assumed, not confirmed with Vercel).
- **Phone app:** version 1.0.0 (5) for iPhone and 1.0.0 (4) for Android exist. Small improvements since then can wait. No new build is needed. No build was started.
- **Two faults found on the billing screen on 26 December and fixed in this branch:** on a laptop the item names were squeezed, and in the payment window the UPI amount was cut off, so 421 looked like 42.

## 10. CI/CD

Before: each push to an open request ran everything twice, 20 to 27 minutes. Now: five parts side by side, only where files changed, and one run per push. No essential test was removed. Nothing deploys by itself. The new workflow is valid, but **has not run on GitHub yet**.

## 11. Changes

- `e8e569c` A refused sale says which dish needs the ingredient and whose stock was checked.
- `99181bf` Growth at ₹1,999, a sellable public API, and real payments refused until the real seller is set.
- `d1fc4d7` Agreed prices stay, no GST without a GSTIN, checks in five parts, documents.
- This commit: the billing screen fix, one corrected test, the new README, the licence, the developer guide and this review.

## 12. Tests

Run on 26 December 2026 on this branch, against test databases on this computer.

| Tests | Passed | Failed | Skipped |
|---|---|---|---|
| API | 762 | 0 | 2, they need Redis |
| Website | 93 | 0 | 0 |
| Shared rules | 106 | 0 | 0 |
| Phone app | 212 | 0 | 0 |
| Browser, whole journeys | 73 | 0 | 0 |

Types and code style: no findings in all four parts.

One API test failed in the first run. The program was right and the test was not: it closed the same order twice at once and gave a reason only once, so the result depended on which came first. The test was corrected, and its half of the API tests was run again.

**Not run:** the new workflow on GitHub, the start test of the Docker image, a real Razorpay payment, load tests on the live hosting, and the full list on real phones.

## 13. AWS costs

A month, Singapore, 730 hours, at ₹92.95 for a dollar, without tax. Prices read on 25 December 2026.

| Choice | USD | INR, about |
|---|---|---|
| No move: Render 512 MB and Neon paid | 26.70 | 2,480 |
| Lightsail 4 GB and Neon paid | 43.70 | 4,060 |
| **EC2 t3.medium, logs and Neon paid (recommended later)** | **71.23** | **6,620** |
| EC2 and RDS | 91.52 | 8,510 |

Credits of $1,000 would pay the server and logs for about 19 months. Neon is counted separately. Use grows with traffic, so these are estimates.

## 14. What blocks the launch

1. The database change and the seller's details on live.
2. Publishing Starter and Growth.
3. The Razorpay account, and one real payment.
4. Hosting: free servers sleep and have small limits. Paid hosting needs the owner's yes.
5. A daily backup.
6. The app stores: App Store review, and for Google Play the test with 12 people for 14 days.
7. A lawyer should read the terms, privacy and refund pages.

## 15. Approval checklist

| Item | Result |
|---|---|
| Code for the core product | Ready |
| Starter and Growth in the code | Ready |
| No GST for TeamGoDevs in the code | Ready |
| New CI checks | Ready after configuration: first run on GitHub |
| Prices, seller and database change on live | Requires owner approval |
| Publishing Starter and Growth | Requires owner approval |
| Switching off the two demo staff accounts | Requires owner approval |
| Trials for the public | Blocked until the plans are published |
| Real payments | Blocked until the Razorpay account is approved |
| Paid Render and Neon | Requires owner approval |
| Daily backup | Blocked: a place and a schedule are not chosen |
| Phone apps in the stores | Blocked: reviews and tests are not finished |
| AWS | Requires owner approval, and credits |
| Professional | Blocked until its limits are decided |
