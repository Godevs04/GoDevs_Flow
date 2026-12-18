# Database Design (MongoDB)

Conventions
- `_id`: ObjectId. Timestamps `createdAt`, `updatedAt` on every collection.
- **T** = tenant-scoped (carries `organizationId`, enforced by `tenantScopedPlugin`). **B** = also branch-scoped (`branchId`).
- Money: integer minor units (`…Minor`), currency on the organisation (`INR` default). Rates: `…Bp` (basis points ×100; `1800` = 18%).
- Quantities: integer milli-units (`qtyMilli`; 1 unit = 1000).
- Unbounded histories are **separate collections** (stock movements, journal lines, audit) — never arrays in a parent document.
- Soft delete via `archivedAt` for master data; transactional records are never deleted (void/reverse instead).

## Phase 1 collections (implemented)

| Collection | Scope | Key fields | Indexes |
|---|---|---|---|
| `platformUsers` | platform | email, passwordHash, name, role (`super_admin`\|`operator`\|`support`), status | `email` unique |
| `organizations` | root | name, slug, legalName, gstin, country, currency, timezone, industry, status (`active`\|`suspended`), ownerUserId, settings | `slug` unique |
| `branches` | T | name, code, address, gstin, phone, isDefault, archivedAt | `{organizationId, code}` unique |
| `warehouses` | T+B | name, code, branchId, type, archivedAt | `{organizationId, code}` unique |
| `users` | T | email, passwordHash, name, phone, roleIds[], branchAccess `{all:boolean, branchIds[]}`, status, lastLoginAt | `{organizationId, email}` unique; `email` (login lookup across orgs) |
| `roles` | T | name, key, description, permissions[], system (bool), archivedAt | `{organizationId, key}` unique |
| `sessions` | T or platform | subjectType (`user`\|`platform`), subjectId, organizationId?, familyId, refreshHash, rotatedAt, revokedAt, expiresAt, ip, userAgent | `refreshHash` unique; `expiresAt` TTL; `{subjectId}` |
| `moduleDefinitions` | platform | moduleId, name, version, category, industries[], dependencies[], lifecycle (`draft`\|`published`\|`retired`), priceMonthlyMinor, priceAnnualMinor | `moduleId` unique |
| `moduleEntitlements` | T | moduleId, status, source, activatedAt, activatedBy, deactivatedAt, limits | `{organizationId, moduleId}` unique |
| `subscriptionPlans` | platform | code, name, description, interval prices, includedModules[], limits {users, branches, warehouses}, trialDays, status | `code` unique |
| `subscriptions` | T | planId, planCode, status (`trialing`\|`active`\|`past_due`\|`suspended`\|`cancelled`), interval, currentPeriodStart/End, trialEndsAt, graceEndsAt | `{organizationId}` unique (one current) |
| `auditLogs` | T or platform | actorType, actorId, actorName, organizationId?, action, entity, entityId, summary, changes, ip, requestId, at | `{organizationId, at:-1}`, `{action}`, `{entity, entityId}` |
| `sequences` | T | key (e.g. `invoice:BR01:2026-27`), value | `{organizationId, key}` unique |
| `idempotencyKeys` | T | key, route, requestHash, response, status, expiresAt | `{organizationId, key}` unique; TTL |

## Phase 2–3 collections (designed, not yet implemented)

| Collection | Scope | Notes |
|---|---|---|
| `customers`, `suppliers` | T | contact, GSTIN, credit limit (minor), opening balance → posted as journal, customFields |
| `categories`, `brands` | T | hierarchical via `parentId` + materialised `path` |
| `products` | T | type (`stock`\|`service`\|`recipe`\|`kit`), unit, taxRateBp, hsnSac, trackBatch, trackSerial, attributes schema |
| `productVariants` | T | productId, sku (unique per org), barcode (unique per org), attribute values, prices (retail/wholesale/tiered) |
| `stockBalances` | T | `{warehouseId, variantId, batchId?}` unique; onHandMilli, reservedMilli, damagedMilli; `version` for optimistic checks |
| `stockMovements` | T+B | append-only; type, refType/refId, warehouseId, variantId, batchId, qtyMilli (signed), unitCostMinor, balanceAfterMilli |
| `batches`, `serials` | T | batch no, mfg/expiry; serial/IMEI status |
| `purchaseOrders`, `goodsReceipts`, `purchaseInvoices`, `purchaseReturns` | T+B | header + `lines[]` (bounded by document size; lines capped at 500) |
| `invoices` | T+B | number (from sequence), status, customer snapshot, `lines[]`, tax summary, totals, templateVersionId, renderedSnapshotId, paymentStatus |
| `payments`, `refunds` | T+B | method, amountMinor, gateway refs, idempotency key |
| `ledgerAccounts` | T | code, name, type (asset/liability/equity/income/expense), parentId, system |
| `journalEntries` | T+B | number, date, period, source ref, status (`posted`\|`reversed`), `reversalOf` |
| `journalLines` | T | entryId, accountId, debitMinor, creditMinor, partyId — separate collection for ledger queries |
| `financialPeriods` | T | start/end, status (`open`\|`closed`) |
| `employees`, `departments`, `designations`, `attendance`, `leaveRequests`, `payrollRuns`, `payrollItems`, `salaryStructures` | T | statutory rates in `payrollRules` config, never hard-coded |
| `documentTemplates`, `templateVersions`, `printerProfiles`, `renderedDocuments` | T | invoice designer; snapshots immutable |
| `configurations`, `customFieldDefs`, `workflows`, `formDefinitions`, `dashboards` | T | versioned config documents with `version` + history collection |
| `notifications`, `integrationConfigurations` (secrets encrypted), `supportTickets` | T | |

## Transaction boundaries

Every operation that touches more than one document of financial or stock significance runs in a `session.withTransaction()`:
invoice create (sequence + invoice + stock movements + balances + journal + payment), goods receipt, stock transfer, payroll posting, module activation (entitlement + audit).
