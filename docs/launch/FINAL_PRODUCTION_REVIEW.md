# Final production review

25 to 27 December 2026. For the owner. Merged into `main` with request 7 on 27 December 2026, 00:31 UTC.

**Verified** means it was read or tested on that day. **Assumed** and **recommended** are marked. Changed on live on 26 December, each time with the owner's yes and a verified backup: one database change (`20261230090000_agreed_prices`), the price of Growth, and the deployment of request 6. No plan was published and nothing was bought.

## 1. Executive summary

- The website and the API are live and answer. The main work of a shop (billing, stock, buying, money, staff) works and is covered by tests.
- **Nobody can start a trial or buy today.** No plan is published on the live system.
- **Real payments cannot be switched on yet.** There is no Razorpay business account connected, and the seller on live is still an invented company with an invented GSTIN.
- Growth is ₹1,999 in the code and, since 26 December 2026, on live. Existing subscriptions keep their price.
- **No scheduled backup runs yet.** The nightly job is built and waits for the owner's keys. Backups are made by hand; four were restored and compared, and every table matched.
- **Apple asked for more information** about the iPhone app. The [reply is ready](../release/19-APP-REVIEW-REPLY.md); only the owner can record the video and send it.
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
- **On live since 27 December 2026:** the invented GSTIN is gone and the rate is 0 %. The legal name, PAN and billing email are still those of the demo company. Four old demo invoices carry the invented GSTIN; posted invoices cannot be edited, and they belong to demo shops.
- **Our customers' own bills:** the server adds GST only when the branch or the business has a GSTIN. Without one there is no GST on bills, quotations or the online shop, and no tax invoice. The rate and HSN stay on the items. This is on the branch `phase-6/gst-registration` and not live yet.
- Still open: the composition scheme, and the GST on purchases of a shop without a GSTIN ([known issues](../release/16-KNOWN-ISSUES.md)). Each customer's accountant checks before filing.

## 4. Starter and Growth

| | Starter | Growth |
|---|---|---|
| Month / year | ₹999 / ₹9,990 | ₹1,999 / ₹19,990 |
| People, branches, stock locations | 3 / 1 / 2 | 15 / 5 / 10 |
| Where | Web | Web, Android, iPhone |
| Limits enforced by the server | Yes, tested | Yes, tested |
| Price on live | Right | Right since 26 December 2026: ₹1,999 / ₹19,990. Not published |
| Published on live | **No** | **No** |

Existing subscriptions keep the price they agreed to. The database change for this is on live since 26 December 2026, and was made before the price changed. The ten demo businesses on Growth keep ₹2,499.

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
| Online payment, refunds, disputes | Implemented, not fully tested. Only against a stand-in, never a real Razorpay account. Razorpay's real window opens under the website's strict rule |
| Public API and webhooks | Implemented and tested. An outside security check is recommended before the first customer |
| Setups for 18 trades | Implemented, not fully tested. Tests pass; no real pilot shop yet, so not advertised |
| Renewal | Partially implemented. The customer pays each invoice; no automatic charge |
| Customer and supplier portal, advanced reports and automation, more than one trade, SMS, AI, reading bills from photos, own branding, dedicated installation, priority support | Not implemented. The server refuses to switch them on |
| Real payments, Professional, app store badges | Disabled intentionally |

## 7. Razorpay

**Works with the stand-in:** order, signature check, webhook, the same message twice, refund, dispute, later matching of payments.

**The 13 events to tick, the order of the steps and the test payment** are in [Switch on real payments](RAZORPAY_GO_LIVE.md).

**Missing before real payments:**

1. A Razorpay business account, approved.
2. The real seller name, address and mail on live.
3. Live keys and webhook secret, typed by the owner into Render. Never into the code.
4. The webhook `https://api.godevsflow.com/api/v1/webhooks/razorpay`.
5. One real payment and one real refund.

**Built since the first version of this review:**

- **Disputes** (chargebacks) appear under **Needs attention**, and staff get a mail at each step.
- **Closing a business** stops new renewal bills. The business works until the day it is erased. If the owner keeps it, billing goes on.
- **A closed business whose 30 days are over** causes one mail to staff. A person still erases it.

**On purpose not automatic:** access after a refund or a lost dispute. Staff decide, with a button that opens the business.

## 8. Security and backups

**Verified:** customers are kept apart by row-level security on 266 of 282 tables. Three tables with a business number have no such rule: sessions, the platform's record of changes, and dedicated installations. They are read only by the server's own code. Sign-in and sign-up are limited in speed. Files need a permission. No key or environment file was ever committed. The package check shows 6 moderate and no high findings. No live account uses the public demo password.

**To do:**

| What | Why |
|---|---|
| Switch off two demo staff accounts on live, one with full rights | No two-step sign-in. They were never used |
| Switch on the [nightly backup](../infrastructure/NIGHTLY_BACKUP.md) | Today a backup exists only when somebody makes one. The job needs a bucket and keys of the owner |
| Make the repository private again | It is public for the free Vercel plan |

**Done on 26 December:**

- **`TRUST_PROXY` measured on live:** the server counts the caller's real address, and an invented address changes nothing.
- **The website's content rule is strict**, and live since 27 December. Checked there in a browser: 11 pages of the app opened without a fault. The rule refuses one script that Cloudflare adds to count visitors; the site does not need it. It was tested with all browser journeys, and with Razorpay's real payment window and a made-up key. One library tries `eval`, is refused, and works without it.

**Backup test:** four live backups were restored on this computer: 25 December 02:53 and 21:26 UTC, 26 December 13:17 UTC and 27 December 00:31 UTC. Every table matched. See [database backups](../execution/DATABASE_BACKUPS.md).

**A mistake to know about:** on 25 December a test ran against the owner's local development database, not against a test database. Two additions, `system_mails` and `agreed_prices`, were applied there without a backup first. Nothing was deleted, and live was checked and is untouched. A backup was then made and verified.

## 9. Website and phone app

- **Website:** the pages answer. `/pricing` and `/questions` gave "not found"; now they lead to the prices on the home page and to the questions page. No invented customers, numbers or awards were found.
- **Vercel:** the free plan is meant for non-commercial use. Check the terms before you sell (assumed, not confirmed with Vercel).
- **Phone app:** version 1.0.0 (5) for iPhone and 1.0.0 (4) for Android exist. Build 6 for iPhone was ordered on 26 December with the owner's yes: a layout fix for the iPhone Duo and clearer messages for refused sales. It was uploaded to Apple on 27 December without errors. No new Android build.
- **App Store:** version 1.0 (5) came back with guideline 2.1, a request for information. The sign-in given to Apple was a limited employee account, and the notes held one sentence. Both are corrected. Next: the video and the [reply](../release/19-APP-REVIEW-REPLY.md).
- **Two faults found on the billing screen on 26 December and fixed in this branch:** on a laptop the item names were squeezed, and in the payment window the UPI amount was cut off, so 421 looked like 42.

## 10. CI/CD

Before: each push to an open request ran everything twice, 20 to 27 minutes. Now: five parts side by side, only where files changed, and one run per push. No essential test was removed. The new checks ran on GitHub for request 6 and passed, all eleven.

**A merge into `main` goes live by itself.** Vercel and Render both deploy it. So a change of the database has to be made on live, after a backup, **before** the merge. To decide yourself, switch off Auto-Deploy in Render's settings.

## 11. Changes

- `e8e569c` A refused sale says which dish needs the ingredient and whose stock was checked.
- `99181bf` Growth at ₹1,999, a sellable public API, and real payments refused until the real seller is set.
- `d1fc4d7` Agreed prices stay, no GST without a GSTIN, checks in five parts, documents.
- `55e3eb0` The billing screen fix, one corrected test, the new README, the licence, the developer guide and this review.
- The commit after it: disputes, billing of closing businesses, the reminder to erase, the strict content rule, two short addresses, the nightly backup job, the reply to Apple, and corrected documents. **It needs no change of the database.**

## 12. Tests

Run on 26 December 2026 on this branch, against test databases on this computer.

| Tests | Passed | Failed | Skipped |
|---|---|---|---|
| API | 768 | 0 | 2, they need Redis |
| Website | 95 | 0 | 0 |
| Shared rules | 106 | 0 | 0 |
| Phone app | 212 | 0 | 0 |
| Browser, whole journeys, with the strict content rule | 73 | 0 | 0 |

Types and code style: no findings in all four parts.

**27 December, after the bill fix (address, title without a GSTIN):** API 769 passed, 0 failed, 2 skipped; website 95 passed. The phone app and the shared rules did not change.

**27 December, after the GST rule for our customers' bills:** API 775 passed, 0 failed, 2 skipped (they need Redis); website 95 passed; phone app 212 passed; browser journeys 74 passed. Two payment journeys and the new GST journey failed at first: the strict content rule refused our stand-in for Razorpay (they passed with its address allowed), and the new test clicked the wrong line (corrected).

These are the final runs. Before them, six tests failed for reasons outside the program:

- **Four API tests:** the test database had too few connections for both halves at once. With more connections, both halves were run again in full and passed.
- **Two payment journeys:** the strict content rule refused our stand-in for Razorpay, as it should. With the stand-in's address in the place of Razorpay's, they passed.

Earlier the same day one API test depended on luck. The test was corrected.

**On GitHub, for request 6:** all parts passed, also the production image: build, database change twice, start, encrypted backup and restore.

**Light load on live, 26 December:** five requests a second for eight seconds each.

| Address | Requests | Failed | Middle | Slowest |
|---|---|---|---|---|
| API with database | 40 | 0 | 149 ms | 1.3 s |
| Public prices | 40 | 0 | 178 ms | 2.1 s |
| Website | 40 | 1 | 391 ms | 34.7 s |

The failed website request did not come back in 12 more tries at once. The cause is not known; it can also be the line of the computer that measured.

**Heavy load, on this computer, 26 December:** 40 people at once for 40 seconds, half of them selling the same item. 855 sales and 3,880 reads, no error. Half of the sales took less than 0.9 s, 95 of 100 less than 1.8 s. Afterwards every bill had its own number, the stock was right to the piece, and debit and credit were equal. The free server on live is much weaker, so these times do not hold there.

**Phone app, iPhone simulator, 26 December:** eight journeys passed: sale, offers, new item with a photo, delivery, the same delivery twice, cash shift, a plan without the app, and deleting an account. Two of them stopped at first, because the scripts did not choose a branch and did not expect a notice of a new iPhone. The scripts were corrected; the app was not changed.

**What Apple's reviewer needs, on live, read only:** all five sign-ins work, and so do the help and legal pages. One purchase order waits for approval.

**Not run:** a real Razorpay payment, a heavy load test on live (it would stop the free server while Apple is testing), the nightly backup job, and the full list on real phones.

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

1. The seller's details on live.
2. Publishing Starter and Growth.
3. The Razorpay account, and one real payment.
4. Hosting: free servers sleep and have small limits. Paid hosting needs the owner's yes.
5. Keys and a bucket for the nightly backup.
6. The app stores: App Store review, and for Google Play the test with 12 people for 14 days.
7. A lawyer should read the terms, privacy and refund pages.

## 15. Approval checklist

| Item | Result |
|---|---|
| Code for the core product | Ready |
| Starter and Growth in the code | Ready |
| No GST for TeamGoDevs in the code | Ready |
| New CI checks | Ready. Passed on GitHub |
| Prices and database change on live | Done on 26 December 2026 |
| Seller's details on live | GSTIN removed, GST 0 %. Blocked: needs the owner's legal name, address and billing email |
| Merging a branch | Requires owner approval. It goes live by itself |
| Publishing Starter and Growth | Approved on 27 December 2026. Blocked until the seller's details are real |
| Switching off the two demo staff accounts | Requires owner approval |
| Trials for the public | Blocked until the plans are published |
| Real payments | Blocked until the Razorpay account is approved |
| Paid Render and Neon | Requires owner approval |
| Nightly backup | Ready after configuration: bucket, keys and one test restore |
| iPhone app | Blocked: Apple waits for the owner's video and reply |
| Android app | Blocked: test with 12 people for 14 days |
| AWS | Requires owner approval, and credits |
| Professional | Blocked until its limits are decided |
