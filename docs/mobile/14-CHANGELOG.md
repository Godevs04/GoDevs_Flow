# 14 · Changelog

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
