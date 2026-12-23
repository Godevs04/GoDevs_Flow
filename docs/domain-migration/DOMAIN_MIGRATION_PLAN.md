# Domain migration plan

| Purpose | Address |
|---|---|
| Website and web app | `https://godevsflow.com` |
| API | `https://api.godevsflow.com` |
| Support | `hi@godevsflow.com` |
| Privacy, terms, contact, account deletion | `/privacy`, `/terms`, `/contact`, `/delete-account` on the website |

## Stages

| Stage | Work | State |
|---|---|---|
| 1 Audit | [Audit](DOMAIN_AUDIT.md), [inventory](DOMAIN_REFERENCE_INVENTORY.md) | Done |
| 2 Plan | This document | Done |
| 3 Local change | See below | Done |
| 4 Local check | [Test plan](MIGRATION_TEST_PLAN.md) | Done |
| 5 Staging | Needs the domain and a server | Owner |
| 6 Production readiness | [Infrastructure](INFRASTRUCTURE_DEPENDENCIES.md), [email](EMAIL_AND_DELIVERABILITY_PLAN.md) | Owner |
| 7 Production | Only with the owner's approval | Not started |
| 8 Check afterwards | Second half of the test plan | Not started |

## Local changes

| File | Change |
|---|---|
| `packages/shared/src/site.ts` (new) | The website address and support email, once. Web, phone and API read them from here |
| `apps/web/src/home/*` | Use the shared values; canonical address on each public page |
| `apps/web/index.html`, `public/robots.txt`, `public/sitemap.xml` | Description for shared links; search engines are kept out of the app |
| `apps/web/vercel.json` | `www` goes to the main address |
| `apps/api/src/config.ts` | The API does not start when `CORS_ORIGINS` holds `*` or something that is not a plain address |
| `apps/api/src/modules/platform/tenant-billing.routes.ts` | Shared support email |
| `apps/mobile/src/lib/env.ts`, `eas.json` | New website and API address |
| `infrastructure/nginx/api.godevsflow.com.conf` | Replaces the file for the old address |
| `.env.example`, active documents | New values |

Not changed: app identifiers, database, accounts of other services.

## Risks

| Risk | What to do |
|---|---|
| Someone else registers the domain first | Register it now |
| Website and API end up under different domains | Sign-in breaks. Both must be under `godevsflow.com` |
| Email is sent before SPF, DKIM and DMARC work | It lands in spam. Follow the email plan first |
| The domain is misspelled somewhere | A test holds the exact address and email, and the repository was searched for the wrong spelling |
