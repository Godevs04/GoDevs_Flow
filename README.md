<p align="center">
  <a href="https://godevsflow.com"><img src="docs/readme/banner.jpg" alt="GoDevsFlow: bills, stock and money in one place" width="100%"></a>
</p>

<p align="center">
  <a href="https://godevsflow.com"><b>Website</b></a> &nbsp;·&nbsp;
  <a href="https://godevsflow.com/contact"><b>Contact</b></a> &nbsp;·&nbsp;
  <a href="https://godevsflow.com/support"><b>Support</b></a> &nbsp;·&nbsp;
  <a href="https://godevsflow.com/privacy"><b>Privacy</b></a> &nbsp;·&nbsp;
  <a href="LICENSE"><b>Licence</b></a>
</p>

# GoDevsFlow

GoDevsFlow is business software for shops and growing companies in India. Make a bill, and the stock, the cash and the
customer's account are updated with it. It runs in the browser, with a phone app for Android and iPhone.

It is built and owned by **TeamGoDevs**.

## See it

<table>
  <tr>
    <td width="50%"><img src="docs/readme/billing.jpg" alt="Billing counter with four items and the total"><br><b>Billing counter.</b> Scan or type a name. Take cash, UPI or card, or a part of each.</td>
    <td width="50%"><img src="docs/readme/home.jpg" alt="Home page with today's sales, bills and money to collect"><br><b>Home page.</b> Today's sales, who owes you and whom you owe.</td>
  </tr>
  <tr>
    <td><img src="docs/readme/reorder.jpg" alt="List of items that are running low, by supplier"><br><b>What to reorder.</b> Items that run low, grouped by supplier.</td>
    <td><img src="docs/readme/gst.jpg" alt="GST summary for the month"><br><b>GST summary.</b> Collected from your bills, ready to check with your accountant.</td>
  </tr>
</table>

<p align="center"><img src="docs/readme/phone.jpg" alt="Four screens of the phone app: home, new sale, checkout and invoice" width="100%"></p>

<sub>The pictures show a demo shop. The names and numbers are examples.</sub>

## What it does

| Area | What you can do |
|---|---|
| **Sell** | Billing counter, barcode scanning, offers, bills on hold, returns with credit notes, quotations, printed and shared bills |
| **Customers** | Purchase history, credit limits, money owed, loyalty points |
| **Stock** | Stock by location, a ledger of every movement, transfers, counts, batches and expiry, price labels, reorder list |
| **Buy** | Suppliers, goods receipts, supplier payments; purchase orders and approvals |
| **Money** | Cash registers with a counted closing, expenses, cash and bank, profit and loss, GST summary |
| **People** | Own sign-in for each person, roles, attendance, leave, salary |
| **Control** | Several branches, approvals, two-step sign-in, a record of important changes |

What you get depends on your plan.

## Plans

| | Starter | Growth |
|---|---|---|
| For | One shop | A growing business |
| People | 3 | 15 |
| Branches | 1 | 5 |
| Stock locations | 2 | 10 |
| Works on | Web | Web, Android and iPhone |

Larger company? [Write to us](https://godevsflow.com/contact). Prices and what is open for sign-up are on [godevsflow.com](https://godevsflow.com).

## How it is built

One API serves the website and the phone app, so the same rules apply everywhere.

| Part | Made with |
|---|---|
| Website | React, Vite, TypeScript |
| Phone app | React Native with Expo |
| API | Node.js, Express, Prisma |
| Database | PostgreSQL, with each business kept apart by row-level security |
| Payments | Razorpay |

Amounts are kept in whole paise, never in rounded decimals. Posted bills are not edited: a correction is a new entry.

For the team: [developer setup](docs/DEVELOPER-SETUP.md) and [system architecture](docs/01-system-architecture.md).

## Owner

**Kavinkumar K** · [@Kavin1421](https://github.com/Kavin1421) · TeamGoDevs

- Questions and sales: [hi@godevsflow.com](mailto:hi@godevsflow.com)
- Found a security problem? Please write to [hi@godevsflow.com](mailto:hi@godevsflow.com) and do not open a public issue.

## Licence

Copyright © 2026 Kavinkumar K, TeamGoDevs. All rights reserved.

This is private, commercial software and not open source. You may read it here, but you may not use, copy, change, share
or sell it without written permission. See [LICENSE](LICENSE).
