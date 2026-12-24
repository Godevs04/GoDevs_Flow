# 03 · API integration matrix

What each mobile screen calls. All paths are under `/api/v1`. The server checks every permission; the app uses the same keys only to hide what would be refused.

| Screen | Endpoint | Permission | Notes |
|---|---|---|---|
| Sign in | `POST /auth/login` | none | `x-gdf-client: mobile` returns the refresh token in the body. 409 lists the businesses to choose from |
| Session | `POST /auth/refresh`, `POST /auth/logout` | none | The token is replaced on every refresh. A reused token ends the session |
| Home | `GET /dashboard` | `pos.sale.view` | Filter: branch. No date filter on the server |
| Approvals | `GET /approvals`, `POST /approvals/:id/approve\|reject\|done` | per task | Server decides who may act |
| Alerts | `GET /notifications`, `POST /notifications/:id/read`, `/read-all`; socket event `notification` | own only | In-app only; no push channel |
| New sale | `GET /products?sellable=true`, `GET /products/lookup`, `POST /sales/preview`, `POST /sales` | `pos.sale.create` | `Idempotency-Key` on `/sales` |
| Sales | `GET /sales`, `GET /sales/:id`, `GET /print/sales/:id` | `pos.sale.view` | PDF is laid out on the phone from saved figures |
| Return | `POST /sales/:id/return` | `pos.sale.refund` | `Idempotency-Key` |
| Void | `POST /sales/:id/void` | `pos.sale.void` | Reason required |
| Products | `GET /products`, `GET /products/:id` | `catalog.product.view` | |
| Stock | `GET /stock`, `/stock/movements`, `/stock/batches` | `inventory.stock.view` | |
| Adjust stock | `POST /stock/adjustments` | `inventory.adjustment.create` | `Idempotency-Key` |
| Transfers | `GET/POST /stock/transfers`, `POST …/:id/receive\|cancel` | `inventory.transfer.*` | `Idempotency-Key` on create |
| Purchase orders | `GET/POST /purchase-orders`, `GET/PATCH /:id`, `POST …/approve\|reject\|cancel` | `purchasing.order.*` | `Idempotency-Key` on create. A change replaces the whole order |
| Goods received | `GET /purchases`, `/:id` | `purchasing.receipt.view` | View only |
| Suppliers | `GET/POST /suppliers`, `GET/PATCH /:id`, `GET /custom-fields/supplier` | `purchasing.supplier.*` | A change sends only the changed fields |
| Confirm email | `POST /auth/verify-email/send` | signed in | Offered while the session says `confirmEmail` |
| Customers | `GET/POST /customers`, `GET /customers/:id`, `POST …/receipts` | `crm.customer.*`, `crm.receipt.create` | `Idempotency-Key` on receipts |
| Expenses | `GET/POST /expenses`, `GET /accounts` | `accounting.expense.*`, `accounting.account.view` | `Idempotency-Key`; posted at once |
| Financial summary | `GET /financials/profit-loss`, `GET /accounts` | `accounting.report.view` | Whole business |
| Reports | `GET /reports/{payments,item-sales,cashiers,branches,sales-register,purchase-register,stock-valuation,receivables}` | per report | Not paged by the server |
| Employees | `GET /employees`, `/:id` | `hrm.employee.view` | The API leaves out salary, bank and ID details without `payroll.run.view`; the app never shows them |
| Attendance | `GET/POST /attendance` | `hrm.attendance.*` | |
| Leave | `GET/POST /leave`, `POST /leave/:id/approve\|reject\|cancel` | `hrm.leave.*` | |
| Claims | `GET /reimbursements`, `POST …/approve\|reject` | `hrm.reimbursement.*` | |
| Holidays | `GET /holidays` | `hrm.holiday.view` | |
| Delete account | `GET/POST /account/deletion`, `POST /account/business-closure`, `POST …/cancel` | own account; closing is for the owner | Needs the password |
| Documents | `GET /documents`, `POST /documents/:id/link` | `documents.document.view` | The link works for 5 minutes |
| Help and support | `GET /support`, `GET/POST /support/conversations`, `/:id`, `/:id/messages`, `/:id/read`, `/:id/resolve`, `…/messages/:id/files`, `GET /support/files/:id`, `GET/POST /support/calls`, `/slots`, `/:id/cancel` | none; own requests, those of the business with `core.support.manage` | `Idempotency-Key` on new requests, messages and calls |

## Added to the API for mobile

Both are additive; the web app behaves as before.

1. **Token delivery.** With `x-gdf-client: mobile`, login, register and refresh return `refreshToken` in the body, and refresh and logout read it from the body. No cookie is set or read.
2. **`POST /sales/preview`.** Prices a cart with the same `quoteSale()` code and saves nothing.

## Not available from the API

| Wanted | Missing |
|---|---|
| Forgot password, OTP | No endpoint |
| Push notifications | No device registration and no push channel |
| Sign out other devices | No session list |
| Own leave, own payslip, own check-in, GPS attendance | No employee self-service or location endpoint |
| Expense approval | Expenses are posted when saved |
| Follow-up tasks, announcements | No endpoint |
| Status lookup for a sale by key | Not needed: sending the same key again returns the saved sale |
