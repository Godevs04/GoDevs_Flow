# API Endpoint Inventory (generated)

Generated from the route files by `node scripts/gen-api-doc.mjs` — 818 routes. Paths are mounted under
`/api/v1` (platform routes under `/api/v1/platform`). "Permission" is the RBAC check on the route; `—` means the
route checks access inside the handler (for example "own records only") or is part of sign-in. Every tenant route
is also scoped to the signed-in organisation by the tenancy plugin. `(NAME)` means any permission from the list
`NAME` defined in that route file. Conventions are in
[API Standards](03-api-standards-and-inventory.md).

## accounting

| Method | Path | Permission |
|---|---|---|
| GET | `/accounts` | `accounting.account.view` |
| POST | `/accounts` | `accounting.account.manage` |
| PATCH | `/accounts/:id` | `accounting.account.manage` |
| GET | `/accounts/:id/ledger` | `accounting.journal.view` |
| GET | `/journals` | `accounting.journal.view` |
| POST | `/journals` | `accounting.journal.create` |
| POST | `/journals/:id/reverse` | `accounting.journal.void` |
| GET | `/expenses` | `accounting.expense.view` |
| GET | `/expenses/categories` | `accounting.expense.create` |
| GET | `/money/summary` | `accounting.summary.view` |
| POST | `/expenses` | `accounting.expense.create` |
| POST | `/expenses/:id/void` | `accounting.expense.void` |
| GET | `/books/periods` | `accounting.period.view` |
| PUT | `/books/lock` | `accounting.period.manage` |
| GET | `/books/year-close/preview` | `accounting.period.view` |
| POST | `/books/year-close` | `accounting.period.manage` |
| POST | `/books/year-close/:id/reopen` | `accounting.period.manage` |
| GET | `/bank/accounts` | `accounting.bank.view` |
| POST | `/bank/:accountId/import` | `accounting.bank.manage` |
| GET | `/bank/:accountId/workspace` | `accounting.bank.view` |
| POST | `/bank/lines/:id/match` | `accounting.bank.manage` |
| POST | `/bank/lines/:id/unmatch` | `accounting.bank.manage` |
| POST | `/bank/lines/:id/ignore` | `accounting.bank.manage` |
| POST | `/bank/lines/:id/post` | `accounting.bank.manage` |
| POST | `/bank/:accountId/auto-match` | `accounting.bank.manage` |
| GET | `/assets` | `accounting.asset.view` |
| GET | `/assets/:id` | `accounting.asset.view` |
| POST | `/assets` | `accounting.asset.create` |
| GET | `/assets/depreciation/preview` | `accounting.asset.view` |
| POST | `/assets/depreciation` | `accounting.asset.manage` |
| POST | `/assets/:id/dispose` | `accounting.asset.manage` |

## agriculture

| Method | Path | Permission |
|---|---|---|
| GET | `/agriculture/overview` | `agriculture.cycle.view` |
| POST | `/agriculture/plots` | `agriculture.plot.manage` |
| PATCH | `/agriculture/plots/:id` | `agriculture.plot.manage` |
| POST | `/agriculture/produce` | `agriculture.cycle.create` |
| POST | `/agriculture/cycles` | `agriculture.cycle.create` |
| POST | `/agriculture/cycles/:id/status` | `agriculture.cycle.edit` |
| PATCH | `/agriculture/cycles/:id` | `agriculture.cycle.edit` |
| GET | `/agriculture/inputs` | `agriculture.input.view` |
| POST | `/agriculture/inputs` | `agriculture.input.create` |
| POST | `/agriculture/inputs/:id/reverse` | `agriculture.input.void` |
| GET | `/agriculture/expenses` | `agriculture.input.view` |
| POST | `/agriculture/expenses` | `agriculture.input.create` |
| POST | `/agriculture/expenses/:id/void` | `accounting.expense.void` |
| GET | `/agriculture/equipment` | `agriculture.plot.view` |
| POST | `/agriculture/equipment` | `agriculture.plot.manage` |
| PATCH | `/agriculture/equipment/:id` | `agriculture.plot.manage` |
| GET | `/agriculture/harvests` | `agriculture.harvest.view` |
| POST | `/agriculture/harvests` | `agriculture.harvest.create` |
| POST | `/agriculture/harvests/:id/reverse` | `agriculture.harvest.void` |
| GET | `/agriculture/sales` | `agriculture.harvest.view` |
| POST | `/agriculture/sales` | `agriculture.sale.create` |
| GET | `/agriculture/procurements` | `agriculture.harvest.view` |
| POST | `/agriculture/procurements` | `agriculture.procurement.create` |
| GET | `/agriculture/pnl` | `agriculture.report.view` |

## automobile

| Method | Path | Permission |
|---|---|---|
| GET | `/workshop/settings` | `automobile.job.view` |
| PUT | `/workshop/settings` | `automobile.reminder.manage` |
| GET | `/workshop/technicians` | `automobile.job.view` |
| GET | `/workshop/vehicles` | `automobile.vehicle.view` |
| POST | `/workshop/vehicles` | `automobile.vehicle.create` |
| PATCH | `/workshop/vehicles/:id` | `automobile.vehicle.edit` |
| GET | `/workshop/vehicles/:id` | `automobile.vehicle.view` |
| GET | `/workshop/reminders` | `automobile.reminder.view` |
| POST | `/workshop/vehicles/:id/reminders` | `automobile.reminder.manage` |
| POST | `/workshop/jobs` | `automobile.job.create` |
| GET | `/workshop/board` | `automobile.job.view` |
| GET | `/workshop/jobs/:id` | `automobile.job.view` |
| PATCH | `/workshop/jobs/:id` | `automobile.job.edit` |
| POST | `/workshop/jobs/:id/parts` | `automobile.job.edit` |
| DELETE | `/workshop/jobs/:id/parts/:index` | `automobile.job.edit` |
| POST | `/workshop/jobs/:id/parts/:index/issue` | `automobile.job.edit` |
| POST | `/workshop/jobs/:id/parts/:index/return` | `automobile.job.edit` |
| POST | `/workshop/jobs/:id/estimate` | `approve or reject` |
| GET | `/workshop/jobs/:id/quote` | `automobile.estimate.view` |

## catalog

| Method | Path | Permission |
|---|---|---|
| GET | `/categories` | `catalog.product.view` |
| POST | `/categories` | `catalog.category.manage` |
| PATCH | `/categories/:id` | `catalog.category.manage` |
| DELETE | `/categories/:id` | `catalog.category.manage` |
| GET | `/products` | `catalog.product.view` |
| GET | `/products/export` | `catalog.product.view` |
| GET | `/products/brands` | `catalog.product.view` |
| GET | `/products/barcode-check` | `catalog.product.create or catalog.product.edit` |
| GET | `/products/lookup` | `catalog.product.view` |
| GET | `/products/:id` | `catalog.product.view` |
| POST | `/products` | `catalog.product.create` |
| POST | `/products/:id/variants` | `catalog.product.create` |
| POST | `/products/import` | `catalog.product.create` |
| PATCH | `/products/:id` | `catalog.product.edit` |
| POST | `/products/:id/archive` | `catalog.product.delete` |
| PUT | `/products/:id/recipe` | `restaurant.recipe.manage` |
| GET | `/products/:id/grid` | `catalog.product.view` |
| PATCH | `/products/:id/grid` | `catalog.product.edit` |
| POST | `/products/:id/copy` | `catalog.product.create` |
| GET | `/size-runs` | `catalog.product.view` |
| POST | `/size-runs` | `catalog.product.create` |
| PATCH | `/size-runs/:id` | `catalog.product.edit` |
| DELETE | `/size-runs/:id` | `catalog.product.edit` |
| POST | `/products/:id/packs` | `catalog.product.edit` |
| PATCH | `/products/:id/packs/:packId` | `catalog.product.edit` |
| DELETE | `/products/:id/packs/:packId` | `catalog.product.edit` |

## construction

| Method | Path | Permission |
|---|---|---|
| GET | `/construction/dashboard` | `construction.site.view` |
| POST | `/construction/projects/:id/site` | `construction.site.manage` |
| GET | `/construction/projects/:id/site-stock` | `construction.material.view` |
| GET | `/construction/material-requests` | `construction.material.view` |
| POST | `/construction/material-requests` | `construction.material.create` |
| POST | `/construction/material-requests/:id/fulfil` | `construction.material.approve` |
| POST | `/construction/material-requests/:id/close` | `construction.material.approve` |
| GET | `/construction/issues` | `construction.material.view` |
| POST | `/construction/issues` | `construction.material.create` |
| POST | `/construction/issues/:id/reverse` | `construction.material.void` |
| GET | `/construction/settings` | `construction.contract.view` |
| PATCH | `/construction/settings` | `construction.site.manage` |
| GET | `/construction/contracts` | `construction.contract.view` |
| POST | `/construction/contracts` | `construction.contract.create` |
| POST | `/construction/contracts/:id/revise` | `construction.contract.approve` |
| POST | `/construction/contracts/:id/close` | `construction.contract.approve` |
| POST | `/construction/contracts/:id/bills` | `construction.contract.create` |
| POST | `/construction/ra-bills/:id/approve` | `construction.contract.approve` |
| POST | `/construction/ra-bills/:id/reject` | `construction.contract.approve` |
| POST | `/construction/ra-bills/:id/reverse` | `construction.contract.void` |
| POST | `/construction/contracts/:id/release-retention` | `construction.payment.create` |
| POST | `/construction/contracts/:id/payments` | `construction.payment.create` |
| GET | `/construction/labour` | `construction.labour.view` |
| POST | `/construction/labour` | `construction.labour.create` |
| POST | `/construction/labour/:id/reverse` | `construction.labour.void` |
| GET | `/construction/dpr` | `construction.dpr.view` |
| POST | `/construction/dpr` | `construction.dpr.create` |
| PATCH | `/construction/dpr/:id` | `construction.dpr.create` |

## core

| Method | Path | Permission |
|---|---|---|
| GET | `/account/deletion` | — |
| POST | `/account/deletion` | — |
| POST | `/account/business-closure` | — |
| POST | `/account/business-closure/cancel` | — |
| GET | `/modules` | `core.module.view` |
| POST | `/modules/:moduleId/activate` | `core.module.configure` |
| POST | `/modules/:moduleId/deactivate` | `core.module.configure` |
| GET | `/subscription` | `core.subscription.view` |
| GET | `/audit-logs` | `core.audit.view` |
| GET | `/setup/guide` | `core.organization.configure or core.user.create or catalog.product.create or purchasing.receipt.create or pos.sale.create` |
| GET | `/setup/industry` | `core.module.configure` |
| POST | `/setup/industry` | `core.module.configure` |
| GET | `/setup/answers` | `core.organization.configure` |
| PATCH | `/setup/answers` | `core.organization.configure` |
| GET | `/setup/industry/change` | — |
| POST | `/setup/industry/preview` | — |
| POST | `/setup/industry/change` | — |
| POST | `/register` | — |
| POST | `/login` | — |
| POST | `/refresh` | — |
| POST | `/logout` | — |
| GET | `/me` | — |
| POST | `/forgot-password` | — |
| POST | `/reset-password` | — |
| POST | `/verify-email` | — |
| POST | `/verify-email/send` | — |
| GET | `/organization` | `core.organization.view` |
| PATCH | `/organization` | `core.organization.configure` |
| GET | `/branches` | `core.branch.view` |
| POST | `/branches` | `core.branch.create` |
| PATCH | `/branches/:id` | `core.branch.edit` |
| GET | `/warehouses` | `core.warehouse.view` |
| POST | `/warehouses` | `core.warehouse.create` |
| PATCH | `/warehouses/:id` | `core.warehouse.edit` |
| GET | `/users` | `core.user.view` |
| POST | `/users` | `core.user.create` |
| PATCH | `/users/:id` | `core.user.edit` |
| GET | `/permissions/catalog` | `core.role.view` |
| GET | `/roles` | `core.role.view` |
| POST | `/roles` | `core.role.manage` |
| PATCH | `/roles/:id` | `core.role.manage` |
| DELETE | `/roles/:id` | `core.role.manage` |

## crm

| Method | Path | Permission |
|---|---|---|
| GET | `/customers` | `crm.customer.view` |
| GET | `/customers/:id` | `crm.customer.view` |
| GET | `/customers/:id/statement` | `crm.customer.view` |
| POST | `/customers` | `crm.customer.create` |
| PATCH | `/customers/:id` | `crm.customer.edit` |
| DELETE | `/customers/:id` | `crm.customer.delete` |
| POST | `/customers/:id/receipts` | `crm.receipt.create` |
| POST | `/customers/:id/receipts/:receiptId/void` | — |
| GET | `/dealer-classes` | — |
| POST | `/dealer-classes` | — |
| PUT | `/dealer-classes/:id` | — |
| DELETE | `/dealer-classes/:id` | — |
| PUT | `/customers/:id/dealer-terms` | — |
| GET | `/customers/:id/dealer` | — |
| GET | `/price-lists` | — |
| GET | `/price-lists/:id` | — |
| POST | `/price-lists` | — |
| PUT | `/price-lists/:id` | — |
| DELETE | `/price-lists/:id` | — |
| GET | `/price-lists/:id/versions` | `wholesale.dealer.view` |
| POST | `/price-lists/:id/versions/:version/restore` | `wholesale.dealer.view` |

## customization

| Method | Path | Permission |
|---|---|---|
| GET | `/customization/catalog` | `core.customization.view` |
| GET | `/customization/:kind` | `core.customization.view` |
| GET | `/customization/:kind/:key` | `core.customization.view` |
| PUT | `/customization/:kind/:key` | `core.customization.configure` |
| GET | `/customization/:kind/:key/versions` | `core.customization.view` |
| POST | `/customization/:kind/:key/rollback` | `core.customization.configure` |
| POST | `/customization/:kind/:key/archive` | `core.customization.configure` |
| POST | `/customization/:kind/:key/restore` | `core.customization.configure` |
| GET | `/customization/workflows/:key/runs` | `core.customization.view` |
| GET | `/custom-fields/:entity` | — |
| GET | `/forms` | `core.form.view or core.form.create` |
| GET | `/forms/:key` | `core.form.view or core.form.create` |
| POST | `/forms/:key/submissions` | `core.form.create` |
| GET | `/forms/:key/submissions` | `core.form.view` |
| GET | `/forms/:key/submissions/export` | `core.form.export` |
| GET | `/approvals` | `core.approval.view` |
| GET | `/approvals/:id` | `core.approval.view` |
| POST | `/approvals/:id/done` | `core.approval.view` |
| GET | `/notifications` | `core.notification.view` |
| POST | `/notifications/read-all` | `core.notification.view` |
| POST | `/notifications/:id/read` | `core.notification.view` |
| GET | `/dashboard-layout` | `core.dashboard.configure` |
| PUT | `/dashboard-layout` | `core.dashboard.configure` |
| DELETE | `/dashboard-layout` | `core.dashboard.configure` |
| GET | `/widgets/:type` | `core.dashboard.configure` |

## documents

| Method | Path | Permission |
|---|---|---|
| GET | `/documents/folders` | `documents.document.view` |
| POST | `/documents/folders` | `documents.folder.manage` |
| PATCH | `/documents/folders/:id` | `documents.folder.manage` |
| GET | `/documents` | `documents.document.view` |
| GET | `/documents/:id` | `documents.document.view` |
| POST | `/documents` | `documents.document.create` |
| POST | `/documents/:id/versions` | `documents.document.edit` |
| PATCH | `/documents/:id` | `documents.document.edit` |
| DELETE | `/documents/:id` | `documents.document.delete` |
| POST | `/documents/:id/link` | `documents.document.view` |
| GET | `/files/:token` | — |

## ecommerce

| Method | Path | Permission |
|---|---|---|
| GET | `/storefront` | `ecommerce.listing.view` |
| PUT | `/storefront` | `ecommerce.listing.manage` |
| GET | `/online-listings` | `ecommerce.listing.view` |
| PUT | `/online-listings/:productId` | `ecommerce.listing.manage` |
| GET | `/coupons` | `ecommerce.coupon.view` |
| POST | `/coupons` | `ecommerce.coupon.manage` |
| PATCH | `/coupons/:id` | `ecommerce.coupon.manage` |
| GET | `/online-orders` | `ecommerce.order.view` |
| GET | `/online-orders/:id` | `ecommerce.order.view` |
| POST | `/online-orders/:id/confirm` | `ecommerce.order.edit` |
| POST | `/online-orders/:id/pack` | `ecommerce.order.edit` |
| POST | `/online-orders/:id/ship` | `ecommerce.order.edit` |
| POST | `/online-orders/:id/deliver` | `ecommerce.order.edit` |
| POST | `/online-orders/:id/cancel` | `ecommerce.order.void` |
| POST | `/online-orders/:id/rto` | `ecommerce.order.refund` |
| POST | `/online-orders/:id/return` | `ecommerce.order.refund` |
| POST | `/online-orders/:id/payment` | `ecommerce.payment.create` |
| POST | `/online-orders/:id/refund-payment` | `ecommerce.order.refund` |
| POST | `/online-orders/:id/note` | `ecommerce.order.edit` |

## education

| Method | Path | Permission |
|---|---|---|
| GET | `/education/settings` | `education.attendance.view` |
| PATCH | `/education/settings` | `education.batch.manage` |
| GET | `/education/courses` | `education.batch.view` |
| POST | `/education/courses` | `education.batch.manage` |
| PATCH | `/education/courses/:id` | `education.batch.manage` |
| GET | `/education/batches` | `education.batch.view` |
| GET | `/education/batches/:id` | `education.batch.view` |
| POST | `/education/batches` | `education.batch.manage` |
| PATCH | `/education/batches/:id` | `education.batch.manage` |
| GET | `/education/batches/:id/attendance` | `education.attendance.view` |
| PUT | `/education/batches/:id/attendance` | `education.attendance.create` |
| GET | `/education/batches/:id/register` | `education.attendance.view` |
| GET | `/education/students` | `education.student.view` |
| GET | `/education/students/:id` | `education.student.view` |
| POST | `/education/students` | `education.student.create` |
| PATCH | `/education/students/:id` | `education.student.edit` |
| POST | `/education/enrolments` | `education.student.create` |
| POST | `/education/enrolments/:id/drop` | `education.student.edit` |
| POST | `/education/enrolments/:id/concession` | `education.fee.approve` |
| POST | `/education/enrolments/:id/refund` | `education.fee.refund` |
| POST | `/education/enrolments/:id/transfer` | `education.student.edit` |
| POST | `/education/fees/collect` | `education.fee.create` |
| GET | `/education/dues` | `education.fee.view` |
| GET | `/education/reports/collections` | `education.report.view` |
| GET | `/education/reports/batches` | `education.report.view` |

## electronics

| Method | Path | Permission |
|---|---|---|
| GET | `/warranty/:serialNo` | `electronics.warranty.view` |
| GET | `/warranty/:serialNo/card` | `electronics.warranty.view` |
| GET | `/claims` | `electronics.claim.view` |
| GET | `/claims/:id` | `electronics.claim.view` |
| POST | `/claims` | `electronics.claim.create` |
| POST | `/claims/:id/status` | `electronics.claim.edit` |

## healthcare

| Method | Path | Permission |
|---|---|---|
| GET | `/clinic/settings` | `healthcare.doctor.view or healthcare.appointment.view` |
| PUT | `/clinic/settings` | `healthcare.settings.configure` |
| GET | `/clinic/services` | `healthcare.appointment.view or healthcare.record.view` |
| POST | `/clinic/services` | `healthcare.settings.configure` |
| GET | `/clinic/doctors` | `healthcare.doctor.view or healthcare.appointment.view or healthcare.record.view` |
| POST | `/clinic/doctors` | `healthcare.doctor.manage` |
| PATCH | `/clinic/doctors/:id` | `healthcare.doctor.manage` |
| GET | `/clinic/patients` | `healthcare.patient.view` |
| POST | `/clinic/patients` | `healthcare.patient.create` |
| GET | `/clinic/patients/:id` | `healthcare.patient.view` |
| PATCH | `/clinic/patients/:id` | `healthcare.patient.edit` |
| GET | `/clinic/day` | `healthcare.appointment.view` |
| POST | `/clinic/appointments` | `healthcare.appointment.create` |
| POST | `/clinic/walk-ins` | `healthcare.appointment.create` |
| GET | `/clinic/visits` | `healthcare.appointment.view` |
| GET | `/clinic/visits/:id` | `healthcare.appointment.view` |
| POST | `/clinic/visits/:id/status` | `healthcare.appointment.edit` |
| POST | `/clinic/visits/:id/consult` | `healthcare.record.edit` |
| GET | `/clinic/visits/:id/record` | `healthcare.record.view` |
| PUT | `/clinic/visits/:id/record` | `healthcare.record.edit` |
| POST | `/clinic/visits/:id/record/addenda` | `healthcare.record.edit` |
| GET | `/clinic/patients/:id/records` | `healthcare.record.view` |
| POST | `/clinic/visits/:id/bill` | `pos.sale.create` |
| GET | `/clinic/reports` | `healthcare.report.view` |

## hotel

| Method | Path | Permission |
|---|---|---|
| GET | `/hotel/settings` | `hotel.reservation.view` |
| PUT | `/hotel/settings` | `hotel.room.manage` |
| GET | `/hotel/room-types` | `hotel.reservation.view` |
| POST | `/hotel/room-types` | `hotel.room.manage` |
| PATCH | `/hotel/room-types/:id` | `hotel.room.manage` |
| GET | `/hotel/rooms` | `hotel.reservation.view` |
| POST | `/hotel/rooms` | `hotel.room.manage` |
| PATCH | `/hotel/rooms/:id` | `hotel.room.manage` |
| DELETE | `/hotel/rooms/:id` | `hotel.room.manage` |
| GET | `/hotel/availability` | `hotel.reservation.view` |
| GET | `/hotel/chart` | `hotel.reservation.view` |
| GET | `/hotel/front-desk` | `hotel.reservation.view` |
| GET | `/hotel/reservations` | `hotel.reservation.view` |
| GET | `/hotel/reservations/:id` | `hotel.reservation.view` |
| GET | `/hotel/reservations/:id/registration-card` | `hotel.reservation.view` |
| POST | `/hotel/reservations` | `hotel.reservation.create` |
| POST | `/hotel/reservations/:id/dates` | `hotel.reservation.edit` |
| POST | `/hotel/reservations/:id/room` | `hotel.reservation.edit` |
| POST | `/hotel/reservations/:id/deposits` | `hotel.folio.create` |
| POST | `/hotel/reservations/:id/check-in` | `hotel.reservation.edit` |
| POST | `/hotel/reservations/:id/charges` | `hotel.folio.create` |
| POST | `/hotel/reservations/:id/charges/:chargeId/void` | `hotel.folio.void` |
| POST | `/hotel/reservations/:id/restaurant-orders` | `hotel.folio.create` |
| POST | `/hotel/reservations/:id/check-out` | `hotel.reservation.edit` |
| POST | `/hotel/reservations/:id/cancel` | `hotel.reservation.void` |
| POST | `/hotel/night-audit` | `hotel.folio.create` |
| GET | `/hotel/housekeeping` | `hotel.housekeeping.view` |
| POST | `/hotel/rooms/:id/status` | `hotel.housekeeping.edit` |
| POST | `/hotel/rooms/:id/assign` | `hotel.housekeeping.manage` |
| GET | `/hotel/reports/occupancy` | `hotel.report.view` |

## hrm

| Method | Path | Permission |
|---|---|---|
| GET | `/exits/policy` | `hrm.exit.view` |
| PUT | `/exits/policy` | `payroll.structure.manage` |
| GET | `/exits` | `hrm.exit.view` |
| GET | `/exits/:id` | `hrm.exit.view` |
| POST | `/exits` | `hrm.exit.create` |
| POST | `/exits/:id/compute` | `hrm.exit.create` |
| POST | `/exits/:id/approve` | `hrm.exit.approve` |
| POST | `/exits/:id/pay` | `hrm.exit.approve` |
| POST | `/exits/:id/cancel` | `hrm.exit.create` |
| GET | `/employees` | `hrm.employee.view` |
| GET | `/employees/:id` | `hrm.employee.view` |
| POST | `/employees` | `hrm.employee.create` |
| PATCH | `/employees/:id` | `hrm.employee.edit` |
| POST | `/employees/:id/exit` | `hrm.employee.delete` |
| POST | `/employees/:id/documents` | `hrm.employee.edit` |
| GET | `/attendance` | `hrm.attendance.view` |
| GET | `/attendance/month` | `hrm.attendance.view` |
| POST | `/attendance` | `hrm.attendance.create` |
| GET | `/leave` | `hrm.leave.view` |
| POST | `/leave` | `hrm.leave.create` |
| POST | `/leave/:id/:decision` | `hrm.leave.view` |
| GET | `/holidays` | `hrm.holiday.view` |
| POST | `/holidays` | `hrm.holiday.manage` |
| DELETE | `/holidays/:id` | `hrm.holiday.manage` |
| GET | `/reimbursements/me` | `(ANY)` |
| GET | `/reimbursements` | `(ANY)` |
| GET | `/reimbursements/:id` | `(ANY)` |
| POST | `/reimbursements` | `hrm.reimbursement.create or hrm.reimbursement.manage` |
| POST | `/reimbursements/:id/approve` | `hrm.reimbursement.approve` |
| POST | `/reimbursements/:id/reject` | `hrm.reimbursement.reject` |
| POST | `/reimbursements/:id/cancel` | `hrm.reimbursement.create or hrm.reimbursement.manage` |
| POST | `/reimbursements/:id/pay` | `hrm.reimbursement.manage` |
| GET | `/reviews/cycles` | `hrm.review.manage` |
| POST | `/reviews/cycles` | `hrm.review.manage` |
| PUT | `/reviews/cycles/:id` | `hrm.review.manage` |
| GET | `/reviews/assignable` | `hrm.review.manage` |
| POST | `/reviews/cycles/:id/assign` | `hrm.review.manage` |
| POST | `/reviews/cycles/:id/close` | `hrm.review.manage` |
| GET | `/reviews` | `hrm.review.view` |
| GET | `/reviews/:id` | `hrm.review.view` |
| PUT | `/reviews/:id/self` | `hrm.review.view` |
| PUT | `/reviews/:id/manager` | `hrm.review.view` |
| POST | `/reviews/:id/finalize` | `hrm.review.manage` |

## integrations

| Method | Path | Permission |
|---|---|---|
| GET | `/api-keys` | — |
| POST | `/api-keys` | — |
| POST | `/api-keys/:id/revoke` | — |
| POST | `/api-keys/:id/rotate` | — |
| GET | `/api-requests` | — |
| GET | `/webhooks` | `public / signed` |
| POST | `/webhooks` | `public / signed` |
| PATCH | `/webhooks/:id` | `public / signed` |
| POST | `/webhooks/:id/new-secret` | `public / signed` |
| DELETE | `/webhooks/:id` | `public / signed` |
| GET | `/webhooks/:id/deliveries` | `public / signed` |
| POST | `/webhooks/deliveries/:id/resend` | `public / signed` |
| GET | `/customers` | — |
| GET | `/customers/:id` | — |
| POST | `/customers` | — |
| GET | `/items` | — |
| GET | `/stock` | — |
| GET | `/invoices` | — |
| GET | `/invoices/:id` | — |
| GET | `/payments` | — |

## inventory

| Method | Path | Permission |
|---|---|---|
| GET | `/stock/holds` | `inventory.hold.view` |
| POST | `/stock/holds` | `inventory.hold.create` |
| GET | `/stock/holds/:id` | `inventory.hold.view` |
| POST | `/stock/holds/:id/decide` | `inventory.hold.approve` |
| GET | `/stock/batches/:id` | `inventory.stock.view or pharmacy.batch.view` |
| POST | `/stock/batches/:id/status` | `inventory.hold.create` |
| GET | `/stock` | `inventory.stock.view` |
| GET | `/stock/movements` | `inventory.stock.view` |
| GET | `/stock/batches` | `inventory.stock.view or pharmacy.batch.view` |
| GET | `/stock/serials` | `inventory.stock.view` |
| GET | `/serials/:serialNo` | `inventory.stock.view` |
| GET | `/stock/adjustments` | `inventory.adjustment.view` |
| POST | `/stock/adjustments` | `inventory.adjustment.create` |
| GET | `/stock/transfer-places` | `inventory.transfer.create` |
| GET | `/stock/transfers` | `inventory.transfer.view` |
| POST | `/stock/transfers` | `inventory.transfer.create` |
| POST | `/stock/transfers/request` | `inventory.transfer.create` |
| POST | `/stock/transfers/:id/decide` | `inventory.transfer.approve` |
| POST | `/stock/transfers/:id/dispatch` | `inventory.transfer.create` |
| GET | `/stock/transfers/:id` | `inventory.transfer.view` |
| POST | `/stock/transfers/:id/receive` | `inventory.transfer.approve` |
| POST | `/stock/transfers/:id/cancel` | `inventory.transfer.approve or inventory.transfer.create` |
| GET | `/stock/counts` | `inventory.count.view` |
| GET | `/stock/counts/:id` | `inventory.count.view` |
| POST | `/stock/counts` | `inventory.count.create` |
| PATCH | `/stock/counts/:id` | `inventory.count.create` |
| POST | `/stock/counts/:id/post` | `inventory.count.approve` |

## jobs

| Method | Path | Permission |
|---|---|---|
| POST | `/exports` | — |
| GET | `/job-runs` | — |
| GET | `/job-runs/:id` | — |
| POST | `/job-runs/:id/link` | — |
| GET | `/job-files/:token` | — |

## logistics

| Method | Path | Permission |
|---|---|---|
| GET | `/logistics/settings` | `logistics.shipment.view` |
| PUT | `/logistics/settings` | `logistics.freight.configure` |
| GET | `/logistics/vehicles` | `logistics.fleet.view` |
| POST | `/logistics/vehicles` | `logistics.fleet.manage` |
| PATCH | `/logistics/vehicles/:id` | `logistics.fleet.manage` |
| GET | `/logistics/drivers` | `logistics.fleet.view` |
| POST | `/logistics/drivers` | `logistics.fleet.manage` |
| PATCH | `/logistics/drivers/:id` | `logistics.fleet.manage` |
| GET | `/logistics/shipments` | `logistics.shipment.view` |
| POST | `/logistics/shipments` | `logistics.shipment.create` |
| GET | `/logistics/shipments/:id` | `logistics.shipment.view` |
| GET | `/logistics/shipments/:id/print` | `logistics.shipment.view` |
| PATCH | `/logistics/shipments/:id` | `logistics.shipment.edit` |
| POST | `/logistics/shipments/:id/status` | `logistics.trip.edit` |
| POST | `/logistics/shipments/:id/invoice` | `logistics.freight.create` |
| POST | `/logistics/billing/consolidated` | `logistics.freight.create` |
| GET | `/logistics/billing/unbilled` | `logistics.freight.create` |
| GET | `/logistics/trips` | `logistics.trip.view` |
| POST | `/logistics/trips` | `logistics.trip.create` |
| GET | `/logistics/trips/:id` | `logistics.trip.view` |
| POST | `/logistics/trips/:id/shipments` | `logistics.trip.edit` |
| POST | `/logistics/trips/:id/dispatch` | `logistics.trip.edit` |
| POST | `/logistics/trips/:id/complete` | `logistics.trip.edit` |
| POST | `/logistics/trips/:id/cancel` | `logistics.trip.edit` |
| POST | `/logistics/trips/:id/expenses` | `logistics.expense.create` |
| GET | `/logistics/reports` | `logistics.report.view` |

## manufacturing

| Method | Path | Permission |
|---|---|---|
| GET | `/boms` | `manufacturing.bom.view` |
| GET | `/boms/:id` | `manufacturing.bom.view` |
| POST | `/boms` | `manufacturing.bom.manage` |
| GET | `/work-orders` | `manufacturing.workorder.view` |
| GET | `/work-orders/:id` | `manufacturing.workorder.view` |
| POST | `/work-orders` | `manufacturing.workorder.create` |
| POST | `/work-orders/:id/release` | `manufacturing.workorder.approve` |
| POST | `/work-orders/:id/issue` | `manufacturing.workorder.edit` |
| POST | `/work-orders/:id/produce` | `manufacturing.workorder.edit` |
| POST | `/work-orders/:id/operations/:index` | `manufacturing.workorder.edit` |
| POST | `/work-orders/:id/cancel` | `manufacturing.workorder.approve` |

## payroll

| Method | Path | Permission |
|---|---|---|
| GET | `/payroll/settings` | `payroll.structure.view` |
| PUT | `/payroll/settings` | `payroll.structure.manage` |
| GET | `/payroll/runs` | `payroll.run.view` |
| GET | `/payroll/runs/:id` | `payroll.run.view` |
| POST | `/payroll/runs` | `payroll.run.create` |
| DELETE | `/payroll/runs/:id` | `payroll.run.create` |
| POST | `/payroll/runs/:id/approve` | `payroll.run.approve` |
| POST | `/payroll/runs/:id/pay` | `payroll.run.approve` |
| GET | `/payroll/payslips/:id` | `payroll.payslip.view` |
| GET | `/payroll/advances` | `payroll.run.view` |
| POST | `/payroll/advances` | `payroll.run.create` |

## platform

| Method | Path | Permission |
|---|---|---|
| GET | `/features` | — |
| GET | `/addons` | — |
| POST | `/addons` | `platform operator` |
| PATCH | `/addons/:id` | `platform operator` |
| POST | `/addons/:id/publish` | `platform operator` |
| POST | `/addons/:id/unpublish` | `platform operator` |
| GET | `/tenants/:id/entitlements` | — |
| POST | `/tenants/:id/exceptions` | `platform operator` |
| POST | `/tenants/:id/exceptions/:exceptionId/end` | `platform operator` |
| POST | `/tenants/:id/addons` | `platform operator` |
| POST | `/tenants/:id/addons/:addonId/end` | `platform operator` |
| POST | `/tenants/:id/usage-corrections` | `platform operator` |
| GET | `/upgrade-insights` | — |
| POST | `/api/v1/webhooks/razorpay` | `public / signed` |
| POST | `/trade-invitations` | `platform operator` |
| GET | `/billing/settings` | — |
| PUT | `/billing/settings` | `platform operator` |
| GET | `/billing/invoices` | — |
| GET | `/billing/invoices/:id` | — |
| POST | `/billing/invoices/:id/reject-payment` | — |
| GET | `/billing/online-payments` | — |
| POST | `/billing/invoices/:id/check-online` | — |
| POST | `/billing/online-payments/:id/settle` | — |
| POST | `/billing/invoices/:id/void` | `platform operator` |
| POST | `/billing/run-renewals` | — |
| GET | `/billing/orders` | — |
| POST | `/billing/orders/:id/cancel` | — |
| GET | `/tenants/:id/billing` | — |
| POST | `/tenants/:id/billing/quote` | — |
| POST | `/tenants/:id/billing/change-plan` | — |
| GET | `/support/grants` | — |
| GET | `/tenants/:id/support` | — |
| GET | `/tenants/:id/support/data/:resource` | — |
| GET | `/releases` | — |
| POST | `/releases` | `platform operator` |
| PATCH | `/releases/:id` | `platform operator` |
| GET | `/deployments` | — |
| POST | `/deployments` | — |
| PATCH | `/deployments/:id` | — |
| POST | `/deployments/:id/version` | — |
| POST | `/auth/login` | — |
| POST | `/auth/mfa/setup` | — |
| POST | `/auth/mfa/enable` | — |
| POST | `/auth/mfa/verify` | — |
| POST | `/auth/refresh` | — |
| POST | `/auth/logout` | — |
| GET | `/auth/me` | — |
| POST | `/security/recovery-codes` | — |
| GET | `/email` | — |
| POST | `/email/test` | — |
| GET | `/overview` | — |
| GET | `/tenants` | — |
| GET | `/tenants/:id` | — |
| POST | `/tenants/:id/suspend` | `platform operator` |
| POST | `/tenants/:id/reactivate` | `platform operator` |
| POST | `/tenants/:id/industry-changes` | `platform operator` |
| PUT | `/tenants/:id/subscription` | `platform operator` |
| PUT | `/tenants/:id/modules/:moduleId` | `platform operator` |
| GET | `/plans` | — |
| POST | `/plans` | `platform operator` |
| PATCH | `/plans/:id` | `platform operator` |
| POST | `/plans/:id/publish` | `platform operator` |
| POST | `/plans/:id/unpublish` | `platform operator` |
| POST | `/plans/:id/apply-additions` | `platform operator` |
| GET | `/modules` | — |
| PATCH | `/modules/:moduleId` | `platform operator` |
| GET | `/audit-logs` | `platform operator` |
| GET | `/public/catalog` | `public / signed` |
| GET | `/billing/overview` | `core.subscription.view` |
| GET | `/billing/invoices` | `core.subscription.view` |
| GET | `/billing/invoices/:id` | `core.subscription.view` |
| POST | `/billing/invoices/:id/checkout` | `core.subscription.manage` |
| POST | `/billing/invoices/:id/checkout/verify` | `core.subscription.manage` |
| POST | `/billing/quote` | `core.subscription.view` |
| POST | `/billing/subscribe` | `core.subscription.manage` |
| POST | `/billing/change-plan` | `core.subscription.manage` |
| POST | `/billing/change-plan/withdraw` | `core.subscription.manage` |
| POST | `/billing/cancel` | `core.subscription.manage` |
| POST | `/billing/resume` | `core.subscription.manage` |
| POST | `/billing/addons/:moduleId/remove` | `core.subscription.manage` |
| POST | `/billing/addons/:moduleId/keep` | `core.subscription.manage` |
| GET | `/billing/entitlements` | `core.subscription.view` |
| GET | `/plan-offers/:feature` | — |
| POST | `/plan-offers/:feature/followed` | — |
| GET | `/billing/recommendations` | `core.subscription.view` |
| POST | `/billing/recommendations/:feature/dismiss` | `core.subscription.view` |
| GET | `/billing/addon-catalogue` | `core.subscription.view` |
| POST | `/billing/addon-quote` | `core.subscription.view` |
| POST | `/billing/addon-orders` | `core.subscription.manage` |
| GET | `/marketplace` | `core.module.view` |
| GET | `/marketplace/orders` | `core.module.view` |
| POST | `/marketplace/orders` | `core.subscription.manage` |
| POST | `/marketplace/orders/:id/cancel` | `core.subscription.manage` |
| GET | `/support-access` | `core.support.view` |
| POST | `/support-access` | `core.support.manage` |
| POST | `/support-access/:id/revoke` | `core.support.manage` |

## printing

| Method | Path | Permission |
|---|---|---|
| GET | `/settings/business` | `core.organization.view` |
| GET | `/settings/trade` | — |
| PATCH | `/settings/business` | `core.organization.configure` |
| PUT | `/settings/logo` | `core.organization.configure` |
| GET | `/print/templates` | `pos.template.view` |
| GET | `/print/templates/:id` | `pos.template.view` |
| POST | `/print/templates` | `pos.template.configure` |
| PUT | `/print/templates/:id` | `pos.template.configure` |
| DELETE | `/print/templates/:id` | `pos.template.configure` |
| POST | `/print/profiles` | `pos.template.configure` |
| DELETE | `/print/profiles/:id` | `pos.template.configure` |
| GET | `/print/sales/:id` | `pos.sale.view` |
| GET | `/print/sales/:id/escpos` | `pos.sale.print` |

## projects

| Method | Path | Permission |
|---|---|---|
| GET | `/projects` | `projects.project.view` |
| POST | `/projects` | `projects.project.create` |
| GET | `/projects/people` | `projects.project.view` |
| GET | `/projects/:id` | `projects.project.view` |
| PATCH | `/projects/:id` | `projects.project.edit` |
| POST | `/projects/:id/milestones` | `projects.project.edit` |
| PATCH | `/projects/:id/milestones/:mid` | `projects.project.edit` |
| POST | `/projects/:id/milestones/:mid/complete` | `projects.project.edit` |
| POST | `/projects/:id/milestones/:mid/bill` | `projects.billing.create` |
| GET | `/projects/:id/tasks` | `projects.task.view` |
| POST | `/projects/:id/tasks` | `projects.task.create` |
| PATCH | `/tasks/:id` | `projects.task.edit` |
| POST | `/tasks/:id/move` | `projects.task.edit` |
| GET | `/timesheets` | `projects.timesheet.view` |
| POST | `/timesheets` | `projects.timesheet.create` |
| PATCH | `/timesheets/:id` | `projects.timesheet.create` |
| DELETE | `/timesheets/:id` | `projects.timesheet.create` |
| GET | `/projects/:id/costs` | `projects.cost.view` |
| POST | `/projects/:id/expenses` | `projects.cost.create` |
| POST | `/projects/:id/costs/:cid/void` | `accounting.expense.void` |

## purchasing

| Method | Path | Permission |
|---|---|---|
| GET | `/suppliers` | `purchasing.supplier.view` |
| GET | `/suppliers/:id` | `purchasing.supplier.view` |
| POST | `/suppliers` | `purchasing.supplier.create` |
| PATCH | `/suppliers/:id` | `purchasing.supplier.edit` |
| POST | `/suppliers/:id/payments` | `purchasing.payment.create` |
| POST | `/suppliers/:id/payments/:paymentId/void` | — |
| GET | `/purchase-orders` | `purchasing.order.view` |
| GET | `/purchase-orders/:id` | `purchasing.order.view` |
| POST | `/purchase-orders` | `purchasing.order.create` |
| PATCH | `/purchase-orders/:id` | `purchasing.order.edit` |
| POST | `/purchase-orders/:id/close` | `purchasing.order.edit` |
| GET | `/purchases` | `purchasing.receipt.view` |
| GET | `/purchases/:id` | `purchasing.receipt.view` |
| POST | `/purchases` | `purchasing.receipt.create` |
| POST | `/purchases/:id/return` | `purchasing.return.create` |
| POST | `/purchases/:id/void` | — |
| GET | `/purchases/:id/files` | `purchasing.receipt.view` |
| POST | `/purchases/:id/files` | `purchasing.receipt.create` |
| POST | `/purchases/:id/files/:fileId/link` | `purchasing.receipt.view` |
| DELETE | `/purchases/:id/files/:fileId` | `purchasing.receipt.create` |

## realestate

| Method | Path | Permission |
|---|---|---|
| GET | `/re/projects` | `real-estate.unit.view` |
| POST | `/re/projects` | `real-estate.project.manage` |
| PATCH | `/re/projects/:id` | `real-estate.project.manage` |
| POST | `/re/projects/:id/units` | `real-estate.project.manage` |
| GET | `/re/units` | `real-estate.unit.view` |
| PATCH | `/re/units/:id` | `real-estate.project.manage` |
| POST | `/re/units/:id/hold` | `real-estate.unit.edit` |
| POST | `/re/units/:id/release` | `real-estate.unit.edit` |
| POST | `/re/units/:id/block` | `real-estate.project.manage` |
| POST | `/re/units/:id/unblock` | `real-estate.project.manage` |
| GET | `/re/partners` | `real-estate.lead.view` |
| POST | `/re/partners` | `real-estate.project.manage` |
| PATCH | `/re/partners/:id` | `real-estate.project.manage` |
| GET | `/re/leads` | `real-estate.lead.view` |
| POST | `/re/leads` | `real-estate.lead.create` |
| PATCH | `/re/leads/:id` | `real-estate.lead.edit` |
| POST | `/re/leads/:id/stage` | `real-estate.lead.edit` |
| POST | `/re/leads/:id/visits` | `real-estate.lead.edit` |
| POST | `/re/leads/:id/visits/:visitId` | `real-estate.lead.edit` |
| GET | `/re/bookings` | `real-estate.booking.view` |
| GET | `/re/bookings/:id` | `real-estate.booking.view` |
| POST | `/re/bookings` | `real-estate.booking.create` |
| POST | `/re/bookings/:id/demands` | `real-estate.booking.edit` |
| POST | `/re/bookings/:id/receipts` | `real-estate.receipt.create` |
| POST | `/re/bookings/:id/documents` | `real-estate.booking.edit` |
| POST | `/re/bookings/:id/agreement` | `real-estate.booking.edit` |
| POST | `/re/bookings/:id/cancel` | `real-estate.booking.void` |
| GET | `/re/settings` | `real-estate.booking.view` |
| PATCH | `/re/settings` | `real-estate.project.manage` |
| GET | `/re/commissions` | `real-estate.commission.view` |
| POST | `/re/bookings/:id/commissions/:cid/approve` | `real-estate.commission.approve` |
| POST | `/re/bookings/:id/commissions/:cid/pay` | `real-estate.commission.create` |
| GET | `/re/bookings/:id/interest` | `real-estate.booking.view` |
| POST | `/re/bookings/:id/interest` | `real-estate.booking.edit` |
| GET | `/re/reports/collections` | `real-estate.report.view` |

## reports

| Method | Path | Permission |
|---|---|---|
| GET | `/dashboard` | `pos.sale.view` |
| GET | `/insights` | `(INSIGHT_PERMISSIONS)` |
| GET | `/reports/sales-register` | `pos.report.view` |
| GET | `/reports/item-sales` | `pos.report.view` |
| GET | `/reports/payments` | `pos.report.view` |
| GET | `/reports/cashiers` | `pos.report.view` |
| GET | `/reports/purchase-register` | `purchasing.receipt.view` |
| GET | `/reports/stock-valuation` | `inventory.valuation.view` |
| GET | `/reports/receivables` | `crm.customer.view` |
| GET | `/reports/branches` | `pos.report.view` |

## restaurant

| Method | Path | Permission |
|---|---|---|
| GET | `/restaurant/floor` | `restaurant.order.view` |
| POST | `/restaurant/floors` | `restaurant.table.manage` |
| POST | `/restaurant/tables` | `restaurant.table.manage` |
| PATCH | `/restaurant/tables/:id` | `restaurant.table.manage` |
| DELETE | `/restaurant/tables/:id` | `restaurant.table.manage` |
| POST | `/restaurant/orders` | `restaurant.order.create` |
| GET | `/restaurant/orders/:id` | `restaurant.order.view` |
| GET | `/restaurant/orders` | `restaurant.order.view` |
| POST | `/restaurant/orders/:id/items` | `restaurant.order.edit` |
| PATCH | `/restaurant/orders/:id/items/:itemId` | `restaurant.order.edit` |
| POST | `/restaurant/orders/:id/items/:itemId/cancel` | `restaurant.order.edit` |
| POST | `/restaurant/orders/:id/kot` | `restaurant.order.create` |
| POST | `/restaurant/orders/:id/transfer` | `restaurant.order.edit` |
| POST | `/restaurant/orders/:id/merge` | `restaurant.order.edit` |
| POST | `/restaurant/orders/:id/bill` | `pos.sale.create` |
| POST | `/restaurant/orders/:id/cancel` | `restaurant.order.void` |
| GET | `/restaurant/kitchen` | `restaurant.kitchen.view` |
| POST | `/restaurant/kitchen/:orderId/items/:itemId` | `restaurant.kitchen.edit` |
| GET | `/restaurant/reservations` | `restaurant.order.view` |
| POST | `/restaurant/reservations` | `restaurant.order.create` |
| POST | `/restaurant/reservations/:id/:status` | `restaurant.order.create` |
| GET | `/restaurant/food-cost` | `restaurant.recipe.view` |
| GET | `/restaurant/food-cost/variance` | `restaurant.recipe.view` |

## retail

| Method | Path | Permission |
|---|---|---|
| GET | `/alterations` | `retail.alteration.view` |
| POST | `/alterations` | `retail.alteration.create` |
| POST | `/alterations/:id/advances` | `retail.alteration.view` |
| POST | `/alterations/:id/status` | `retail.alteration.edit` |
| POST | `/alterations/:id/deliver` | `pos.sale.create` |
| GET | `/pharmacy/prescriptions` | `pharmacy.prescription.view` |
| GET | `/pharmacy/substitutes/:productId` | `catalog.product.view` |

## sales

| Method | Path | Permission |
|---|---|---|
| GET | `/dispatch/pending` | `wholesale.dispatch.view` |
| GET | `/dispatch/invoices/:id` | `wholesale.dispatch.view` |
| POST | `/dispatch/invoices/:id/collected` | `wholesale.dispatch.create` |
| POST | `/dispatch` | `wholesale.dispatch.create` |
| GET | `/dispatch` | `wholesale.dispatch.view` |
| GET | `/dispatch/:id` | `wholesale.dispatch.view` |
| POST | `/dispatch/:id/dispatch` | `wholesale.dispatch.create` |
| POST | `/dispatch/:id/deliver` | `wholesale.dispatch.create` |
| POST | `/dispatch/:id/cancel` | `wholesale.dispatch.manage` |
| GET | `/print/challans/:id` | `wholesale.dispatch.view` |
| GET | `/sales-orders` | `wholesale.order.view` |
| GET | `/sales-orders/:id` | `wholesale.order.view` |
| POST | `/sales-orders/preview` | `wholesale.order.create` |
| POST | `/sales-orders` | `wholesale.order.create` |
| PUT | `/sales-orders/:id` | `wholesale.order.create` |
| POST | `/sales-orders/:id/confirm` | `wholesale.order.create` |
| POST | `/sales-orders/:id/hold` | `wholesale.order.create` |
| POST | `/sales-orders/:id/deliver` | `wholesale.order.create` |
| POST | `/sales-orders/:id/end` | `wholesale.order.create` |
| POST | `/sales-orders/:id/return` | `wholesale.order.view` |
| GET | `/back-orders` | `wholesale.backorder.view` |
| POST | `/back-orders/allocate` | `wholesale.backorder.manage` |
| GET | `/promotions` | `pos.promotion.view` |
| GET | `/promotions/today` | `pos.sale.create or pos.promotion.view` |
| GET | `/promotions/:id` | `pos.promotion.view` |
| POST | `/promotions` | `pos.promotion.manage` |
| PUT | `/promotions/:id` | `pos.promotion.manage` |
| POST | `/promotions/:id/status` | `pos.promotion.manage` |
| GET | `/quotations` | `pos.quotation.view` |
| GET | `/quotations/:id` | `pos.quotation.view` |
| POST | `/quotations/preview` | `pos.quotation.create` |
| POST | `/quotations` | `pos.quotation.create` |
| PUT | `/quotations/:id` | `pos.quotation.edit` |
| POST | `/quotations/:id/status` | `pos.quotation.edit` |
| POST | `/quotations/:id/copy` | `pos.quotation.create` |
| POST | `/quotations/:id/convert` | `pos.sale.create` |
| GET | `/print/quotations/:id` | `pos.quotation.view` |
| POST | `/quotations/:id/order` | `pos.quotation.view` |
| POST | `/sales` | `pos.sale.create` |
| POST | `/sales/preview` | `pos.sale.create` |
| GET | `/sales` | `pos.sale.view` |
| GET | `/sales/for-return` | `pos.sale.refund` |
| GET | `/sales/:id` | `pos.sale.view` |
| POST | `/sales/:id/return` | `pos.sale.refund` |
| POST | `/sales/:id/exchange/preview` | — |
| POST | `/sales/:id/exchange` | — |
| POST | `/sales/:id/void` | `pos.sale.void` |
| GET | `/registers` | `pos.register.view` |
| GET | `/registers/:id` | `pos.register.view` |
| POST | `/registers/open` | `pos.register.view` |
| POST | `/registers/:id/cash` | `pos.register.view` |
| POST | `/registers/:id/close` | `pos.register.view` |
| POST | `/registers/:id/corrections` | `pos.register.view` |

## salon

| Method | Path | Permission |
|---|---|---|
| GET | `/salon/services` | `salon.service.view or services.appointment.view` |
| POST | `/salon/services` | `salon.service.manage` |
| PATCH | `/salon/services/:id` | `salon.service.manage` |
| GET | `/salon/calendar` | `services.appointment.view` |
| POST | `/salon/appointments` | `services.appointment.create` |
| GET | `/salon/package-plans` | `salon.package.view or salon.package.create` |
| POST | `/salon/package-plans` | `salon.package.manage` |
| PATCH | `/salon/package-plans/:id` | `salon.package.manage` |
| GET | `/salon/packages` | `salon.package.view` |
| POST | `/salon/packages` | `salon.package.create` |
| GET | `/salon/membership-plans` | `salon.package.view or salon.package.create` |
| POST | `/salon/membership-plans` | `salon.package.manage` |
| GET | `/salon/memberships` | `salon.package.view` |
| POST | `/salon/memberships` | `salon.package.create` |
| POST | `/salon/checkout` | `pos.sale.create` |
| GET | `/salon/commissions` | `salon.commission.view` |
| GET | `/salon/clients/:customerId` | `salon.client.view or pos.sale.create` |
| PUT | `/salon/clients/:customerId/profile` | `salon.client.edit` |

## services

| Method | Path | Permission |
|---|---|---|
| GET | `/jobs` | `services.job.view` |
| GET | `/jobs/:id` | — |
| POST | `/jobs` | `services.job.create` |
| POST | `/jobs/:id/advances` | — |
| PATCH | `/jobs/:id` | `services.job.edit` |
| POST | `/jobs/:id/status` | `services.job.edit` |
| POST | `/jobs/:id/deliver` | `pos.sale.create` |
| GET | `/jobs/:id/print` | — |
| GET | `/appointments` | `services.appointment.view` |
| POST | `/appointments` | `services.appointment.create` |
| POST | `/appointments/:id/status` | `services.appointment.edit` |
| POST | `/appointments/:id/bill` | `pos.sale.create` |
| GET | `/commissions` | `pos.report.view` |

## support

| Method | Path | Permission |
|---|---|---|
| GET | `/helpdesk/settings` | — |
| PUT | `/helpdesk/settings` | `platform operator` |
| GET | `/helpdesk/staff` | — |
| GET | `/helpdesk/conversations` | — |
| GET | `/helpdesk/conversations/:id` | — |
| POST | `/helpdesk/conversations/:id/read` | — |
| POST | `/helpdesk/conversations/:id/messages` | — |
| POST | `/helpdesk/conversations/:id/messages/:messageId/files` | — |
| GET | `/helpdesk/files/:id` | — |
| POST | `/helpdesk/conversations/:id/notes` | — |
| PATCH | `/helpdesk/conversations/:id` | — |
| GET | `/helpdesk/calls` | — |
| GET | `/helpdesk/calls/:id` | — |
| GET | `/helpdesk/calls/:id/slots` | — |
| POST | `/helpdesk/calls/:id/notes` | — |
| PATCH | `/helpdesk/calls/:id` | — |
| GET | `/helpdesk/enquiries` | — |
| GET | `/helpdesk/enquiries/:id` | — |
| PATCH | `/helpdesk/enquiries/:id` | — |
| POST | `/helpdesk/enquiries/:id/notes` | — |
| GET | `/helpdesk/report` | — |
| GET | `/public/support` | `public / signed` |
| POST | `/public/enquiries` | `public / signed` |
| GET | `/support` | — |
| GET | `/support/conversations` | — |
| POST | `/support/conversations` | — |
| GET | `/support/conversations/:id` | — |
| POST | `/support/conversations/:id/messages` | — |
| POST | `/support/conversations/:id/read` | — |
| POST | `/support/conversations/:id/resolve` | — |
| POST | `/support/conversations/:id/messages/:messageId/files` | — |
| GET | `/support/files/:id` | — |
| GET | `/support/calls` | — |
| GET | `/support/calls/slots` | — |
| POST | `/support/calls` | — |
| POST | `/support/calls/:id/cancel` | — |
