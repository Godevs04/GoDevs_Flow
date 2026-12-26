# 14 · Changelog

## Unreleased

- When stock is missing, a sale says which dish needs the ingredient and whose stock was checked. Checkout names the branch at the top, and the list of branches marks the main one
- New app icon, drawn again as shapes so that it is sharp and the arrow is complete. On iPhone also for dark and tinted home screens, on Android also in one colour
- An animated opening of about two seconds when the app starts. A tap ends it, and a phone set to less motion shows a still picture instead
- Write and change purchase orders: supplier, items by scan or search, packs, rates, expected date and note, saved as a draft or sent for approval. An unfinished order stays on the phone, and after a lost reply the same order is finished, never made twice
- What to reorder fills an order for each supplier, with the suggested quantities
- Add and edit suppliers, also while choosing one for an order or a delivery
- Reports for your own from and to dates
- A note on Profile while your email is not confirmed, with a button to send the link again
- Help & support on the Profile tab: write a request with pictures or a PDF, chat in the support hours, book and cancel calls, and read the answers. Only what support has switched on is offered
- Add and edit items, with barcode, photo, variants, packs and your own fields. Filters for category, brand and low stock
- Receive goods with or without a purchase order: part deliveries, batches, expiry, serial numbers, free goods, and payment at delivery
- Photos of the supplier's bill on a goods receipt, on every plan with receiving
- A delivery that looks already received is not saved again without asking. If it is another delivery, a reason is needed
- When a business receives only against purchase orders, the phone offers nothing else
- A person limited to some branches sees a customer's bills and payments of those branches only
- Corrected: goods kept in batches can be sold by the pack; an exchange on an unpaid bill is never made twice
- Item search finds words in any order, and works with very large catalogues
- An unfinished goods receipt stays on the phone. After a lost reply the same receipt is finished, never made twice
- Purchase costs are no longer sent to people who may not see them
- An unfinished bill stays on the phone when the app closes. It belongs to one person and business; the next person to sign in does not see it
- Cancel a customer receipt, a supplier payment or a goods receipt, with a reason. Only the owner can
- Money: what came in, what went out, dues and GST in plain words, on every plan with billing. Full accounts stay with the Accounting module
- A cash refund or a cash bill's void says when no cash shift is open
- Cash shifts: open with a float, see cash sales, dues, advances, deposits, refunds and expenses, count and close with a reason for any difference, past shifts, and corrections by a manager
- Cash expenses can be paid from the open drawer
- Boutiques, small supermarkets and electronics shops: setup guide, figures and reports of the trade, and its own words
- Exchange items on a bill in one step. After a lost reply the same exchange is finished, never made twice
- Warranty lookup with the scanner, and supplier claims
- Sell by the case or box as well as by the unit, by choosing or scanning the pack
- Offers are shown at checkout, on the bill and on its PDF. Offers today lists what is running. If a price or offer changed, nothing is billed and the new total appears
- When the same cash could leave the drawer twice, the app asks first
- Apply setup shows what it adds before you confirm. Existing roles are changed only on the website
- A warning on an item priced above its MRP
- Not on the phone: making offers and packs, changing industry, importing, labels, warranty card print
- A return says when part of it first reduces what the customer still owes on that bill

## 0.1.0, 23 December 2026 (not released)

First version of the iOS and Android app.

- Sign-in with the web account, choice of business and branch, and app lock with Face ID, fingerprint or passcode
- Home, approvals and in-app alerts
- Billing with search, barcode, serial numbers, prescriptions, discounts, returns and voids, and protection against billing twice
- Invoice PDF, sharing and printing
- Products, stock, movements, expiry, transfers and adjustments
- Purchase orders with approval, goods received, suppliers
- Customers and payments, expenses, financial summary, eight reports
- Employees, attendance, leave, holidays, expense claims, documents
- Delete your account or close the business from Profile, with links to the privacy policy, terms and support
- If the phone's secure storage fails, the app opens at sign-in instead of staying on the splash screen

**API:** sign-in for mobile returns the refresh token in the body, and `POST /sales/preview` prices a cart without saving. Expenses, customer payments, stock adjustments, stock transfers and leave requests accept an `Idempotency-Key`, which adds a database migration. Replies to creating, editing and exiting an employee leave out pay details without payroll access.
