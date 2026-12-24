# Claims, checked against the code

Checked on 24 December 2026 by reading the source. The rows marked ◆ were checked again after the plan rules changed, the same day; tests are listed in [the packaging tests](../saas-packaging/TEST_STRATEGY.md). Paths start at the repository root; `api` means `apps/api/src/modules`.

## May be published

| Claim | Evidence | Status |
|---|---|---|
| A sale updates stock and accounts together | `api/sales/sales.service.ts`, `api/accounting/ledger.service.ts` | Available now |
| GST by place of supply, HSN summary, bill series | `packages/shared/src/billing/index.ts`, `api/sales/numbering.ts`, `api/reports/reports.routes.ts` | Available now |
| Returns, exchanges, quotations | `api/sales/sales.routes.ts`, `quotations.routes.ts` | Available now |
| Offers | `api/sales/promotions.routes.ts`, `packages/shared/src/billing/offers.ts` | Available now |
| Batches, expiry, serial numbers, transfers | `api/inventory/` | Available now |
| Suppliers, receiving, returns, payments | `api/purchasing/` | Available now |
| Warning before the same delivery is saved twice | `api/purchasing/duplicates.ts` | Available now |
| Photos of supplier bills on Starter | `api/purchasing/receipt-files.routes.ts` | Available now |
| Purchase orders only from Growth ◆ | `packages/shared/src/entitlements/index.ts` (`purchasing.orders`) | Available on specified plan |
| Money view on every plan with billing | `api/accounting/money-summary.ts`, `apps/api/test/p0-starter-accounts.test.ts` | Available now |
| Full accounts, employees and documents in Growth ◆ | Example plans in `apps/api/src/scripts/seed.ts`; the live plan decides | Available on specified plan |
| Payroll as an add-on ◆ | `api/payroll/`, `packages/shared/src/modules/catalog.ts` | Available on specified plan |
| Custom fields, forms, workflows, home page, menu | `api/customization/`, `packages/shared/src/customization/index.ts` | Available now |
| Bill design | `api/printing/` | Available now |
| Roles, permissions, branch access | `packages/shared/src/permissions/`, `apps/api/src/middleware/auth.ts` | Available now |
| Businesses separated in the database | `apps/api/prisma/rls.sql`, `apps/api/test/tenancy.test.ts` | Available now |
| Unbalanced entries refused by the database | `apps/api/prisma/constraints/accounting.sql` | Available now |
| Audit log | `apps/api/src/lib/audit.ts` | Available now |
| Passwords stored unreadably (Argon2) | `apps/api/src/lib/auth-tokens.ts` | Available now |
| Pause of 15 minutes after five wrong passwords | `api/core/auth.routes.ts` | Available now |
| Support access by the owner's consent, up to 72 hours, view only | `api/platform/support-access.ts` | Available now |
| Trial without a card, length from the plan ◆ | `api/core/onboarding.service.ts` | Available now |
| After the trial: sign-in works, modules pause, nothing deleted | `apps/api/src/lib/subscription.ts`, `middleware/auth.ts` (`activeModules`) | Available now |
| Moving up costs the difference; moving down gives credit ◆ | `api/platform/billing.service.ts` (`quotePlanChange`) | Available now |
| Moving down is refused until usage fits ◆ | same file (`planConflicts`) | Available now |
| Limits stop new users and branches only | `api/core/limits.ts` | Available now |
| Payment by UPI or bank transfer, confirmed by hand | `api/platform/tenant-billing.routes.ts` | Available now |
| Closed business: 30 days to restore | `api/core/account.service.ts` (`CLOSURE_DAYS`) | Available now |
| Server of one's own | `DEPLOYMENT_MODE` in `apps/api/src/config.ts`, `docs/10-deployment.md` | Requires configuration |

## Held back

| Claim | Evidence | What is missing |
|---|---|---|
| Android and iPhone app in Growth | `apps/mobile/src/app/` (counter, items, receiving, stock, shift, reports) | Not in any store. Not tested on Android or on a real phone |
| Starter has no mobile access ◆ | Enforced by the server since 24 December 2026: `apps/api/src/middleware/auth.ts`, `apps/api/test/p5-entitlements.test.ts` | True. Publish it together with the app line above |
| Three industry setups | `packages/shared/src/industry/index.ts`, `api/retail/`, `api/electronics/` | Real pilot for each |
| "In every plan: one industry" | `includedModulesFor` in the same file | Same |

## Must not be published

| Claim in the brief | Finding | Status |
|---|---|---|
| Public API, API keys, webhooks | Built and tested (`api/integrations/`), not approved for sale | Not to be published before the owner approves |
| Advanced automation, advanced analytics as a plan level | No such level. Workflows and reports are the same in every plan | Planned |
| AI insights, forecasts, anomaly detection, document reading | Not in the code | Planned |
| Integrations with other services | WhatsApp, email and Razorpay are prepared but not connected | External integration required |
| Enhanced reporting in Growth | Growth adds accounting statements only, because it includes that module | Say exactly that |
| White-label, advanced security for Enterprise | Not in the code | Planned |
| Help centre, tickets, phone support | Not in the code. Email only | Planned |
| Backups are made | A tool exists (`scripts/db-backup.mjs`); no server runs it yet | Requires configuration |
| Two-step sign-in for customers | Only for TeamGoDevs staff (`api/platform/staff-mfa.service.ts`) | Planned |
| Encrypted connections | True only when the website and API run with certificates | Requires configuration |
| Certifications, customer numbers, reviews, response times | None exist | — |
