# Launch checklist

Tick a box only when the check was done on the real addresses, not on a developer's computer. Write the date and the name beside it. The reasons and the order are in the [launch plan](GO_DEVSFLOW_LAUNCH_MASTER_PLAN.md), the commands in the [hosting guides](../infrastructure/TEMPORARY_HOSTING_ARCHITECTURE.md).

## 1. Decisions, before anything is published

- [ ] Limits of Starter and Growth: users, branches, stock locations, storage
- [ ] Prices of Starter and Growth, or the decision to start without showing any
- [ ] What happens to trials that end before online payment is open
- [ ] Price at a renewal after a price change, and what a refund does to access
- [ ] Support: which ways, which hours, who is responsible
- [ ] How long enquiries, support files and server logs are kept
- [ ] Legal name, address, GSTIN and the person for complaints
- [ ] Privacy notice, terms and refund rules approved by a lawyer, in the version that is on the website

## 2. Addresses, server and data

- [ ] `godevsflow.com` is registered to the company, with automatic renewal and two-step sign-in at the registrar
- [ ] `https://godevsflow.com` and `https://api.godevsflow.com` answer with a valid certificate; `http` and `www` lead there
- [ ] Vercel, Render and Neon are on plans that allow customers and do not sleep, approved by the owner, and `scripts/hosted-db.mjs check` says that everything is in order
- [ ] Render has 2 GB of memory, and `TRUST_PROXY` was measured there
- [ ] A file was uploaded, downloaded and deleted, and is still there after a new deployment
- [ ] A sale was saved in well under a second, measured from India
- [ ] The production settings hold new secrets, made on the server. None was copied from a developer's computer
- [ ] `MFA_ENCRYPTION_KEY` is set, and a copy is kept in a safe place outside the server
- [ ] A backup was written to another place, and **a restore from that copy was done** and logged in [Database backups](../execution/DATABASE_BACKUPS.md)
- [ ] Monitoring is on, and a test failure reached the person on duty
- [ ] No test business, test plan or demo password exists on the server

## 3. Mail

- [ ] SPF, DKIM and DMARC are set and pass in a received message
- [ ] A message to `hi@godevsflow.com` arrives, and the answer is received
- [ ] "Forgot password" and "Confirm your email" arrive in Gmail, Outlook and one Indian provider, not in spam
- [ ] Their links open `https://godevsflow.com`

## 4. Website

Once each in Chrome, Safari and Firefox, and on an iPhone and an Android phone:

- [ ] Homepage, plans, comparison, About, FAQ, Contact, Support, Privacy, Terms, Refunds and Delete account open and read well
- [ ] Every link in the header, menu and footer works. An unknown address shows "Page not found"
- [ ] Only Starter, Growth and Enterprise are shown. Professional appears nowhere
- [ ] No price, limit, trade or function is shown that was not approved
- [ ] The enquiry form gives a reference number, and the enquiry is in the console
- [ ] A shared link shows the right title and picture in WhatsApp
- [ ] The website is registered in Google Search Console, and the sitemap was accepted

## 5. Trial

With a new business, on the real website:

- [ ] Register with Starter, confirm the email, enter an item, make a bill, print it
- [ ] Register with Growth, make a purchase order, receive it, open and close a cash shift
- [ ] The app shows the right plan and the right end of the trial: 14 days
- [ ] On Starter, purchase orders, accounts and staff records are refused
- [ ] A business set to an ended trial keeps its data, cannot sell, and can reach the plans and support
- [ ] Forgotten password: the link works once, and all other devices are signed out
- [ ] A person deletes the account, and a business asks for deletion

## 6. Online payment, before the first customer can pay

- [ ] The sandbox list in [Billing and trial](BILLING_AND_TRIAL_AUDIT.md) is done with real test keys
- [ ] Live keys and the webhook secret are on the server only
- [ ] The webhook shows as delivered in the Razorpay dashboard
- [ ] One real payment started a plan, its invoice is right, and its refund arrived
- [ ] The accountant accepts the invoice
- [ ] `ONLINE_PAYMENTS_LIVE` was switched on in the website, and the texts about paying are right

## 7. Phone app, before Growth promises it

- [ ] [The 23 steps](../execution/REAL_DEVICE_TEST.md) were done on an iPhone and an Android phone
- [ ] Both apps can be installed from the stores
- [ ] `APP_IN_STORES` was switched on in the website

## 8. Support

- [ ] A question by each way that is switched on was answered by the person responsible
- [ ] Hours and holidays in the console are right, and the website shows the same
- [ ] Nobody promises an answer time

## 9. On the day

- [ ] The newest version is on the server, and its checks on GitHub are green
- [ ] A backup was made just before
- [ ] The way back is known: the previous version and that backup
- [ ] Somebody watches the first hour: errors, registrations, mails
- [ ] Approval of the owner, with date: ______________________
