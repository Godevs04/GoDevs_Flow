# Tests

Results are in the [Sprint 1 test results](../execution/SPRINT_1_TEST_RESULTS.md).

| Asked for | Test |
|---|---|
| Starter web; Starter phone refused; Growth phone | `p5-entitlements` phone tests, phone app `plan.test.tsx` |
| Growth without API, API key works, Enterprise exceptions | `p5-public-api`, `p5-entitlements` |
| Add-on start and end, payment confirmed twice | `p5-entitlements` add-ons |
| Trial start and end, overdue, grace, renewal | `saas-billing`, `p5-entitlements` |
| Move up and down, data kept, phone closes and opens | `p5-entitlements` |
| Limits for users, branches, storage; two at the same time | `p5-entitlements`, `saas-billing` |
| API limits | `p5-public-api` |
| Publishing, hidden plans, unapproved features | `p5-entitlements`, `p5-plans` (browser) |
| Separation of businesses; owners and support staff locked out of the console | Both `p5` files |
| Webhooks: signature, repeated tries, private addresses | `p5-public-api` |

**Cannot be tested yet:** duplicate payment webhooks, a failed online payment, charging for extra use. They are not built.

API tests are in `apps/api/test`, browser tests in `tests/e2e`, phone tests in `apps/mobile/test`.
