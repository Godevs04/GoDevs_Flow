# Hosting without spending

For the owner and developers. Decided by the owner on 24 December 2026: **0 US dollars a month for hosting** until the AWS startup credits arrive. The website and the database are online, **the API is not yet**.

## In short

- **It works for development and internal tests.** The first click after a quiet time takes about a minute.
- **It is not for customers.** Vercel's free plan allows [personal or non-commercial use only](https://vercel.com/terms), and Render says [not to use free instances in production](https://render.com/docs/free).
- **Give no provider a payment card.** Then nothing can be charged; a service stops instead.
- **One part of the plan is not free: Sevalla.** It has [no free allowance for files and asks for a card](https://docs.sevalla.com/billing/pricing). Please decide [below](#decisions-for-the-owner).

## The parts

```
Browser ──► godevsflow.com ────────► Vercel Hobby: website
   │
   └──────► api.godevsflow.com ────► Render Free, Singapore: one API, sleeps after 15 minutes
Phone app (test version) ─► the same API     │
                                             └──► Neon Free, Singapore: PostgreSQL 18, sleeps after 5 minutes
```

| Part | Plan | Cost | Status |
|---|---|---|---|
| Website | Vercel Hobby | 0 | Online at `godevsflow.com` |
| API | Render Free | 0 | `render.yaml` is set to `free`, no account |
| Database | Neon Free | 0 | Tables, restricted user and demo data exist |
| Redis | None | 0 | [Not needed](UPSTASH_REDIS_DECISION.md) |
| Files | Sevalla object storage | 0.02 US dollars for each GB and month, no free allowance | Chosen by the owner on 24 December 2026. The bucket exists; not yet tested with our code |
| Error tracking | Sentry Developer | 0 | **Not in the code.** An account alone does nothing |
| Phone test versions | Expo Free | 0 | Settings exist |
| Checks | GitHub Actions | 0 within the allowance | Running |

Limits and what happens at each: [free plan limits](FREE_TIER_LIMITATIONS.md). Watching them: [usage and cost](USAGE_MONITORING_AND_COST_CONTROLS.md).

## What was changed for sleeping servers

| Problem | Solution |
|---|---|
| The website took a slow server for "signed out" after 20 seconds | It waits up to a minute and a half, says why, and signs nobody out |
| A sign-in renewal that is given up but carried out later looks like a stolen token and ends the session | Both apps first ask a harmless question (`/api/healthz`) and send everything else only after the answer |
| Hourly jobs, such as renewal invoices, would never run on a server that sleeps within the hour | Every job also runs one minute after each start |
| A host between browser and API may keep copies of answers | The API now marks its answers as private |

**Rehearsed on 24 December 2026** with the real API behind a stand-in that sleeps and needs a minute to start, in Chrome: sign in during the start with one click, reload while it sleeps, stay signed in. All passed. **Not yet tested on Vercel and Render themselves.**

The owner lets an uptime service ask `/healthz` every 13 minutes, which keeps the API awake but not the database (decided on 25 December 2026). An open page that refreshes itself, such as the kitchen screen, does count as use.

## Order of the setup

Every step needs the owner's approval first.

1. **Merge** to `main` after the checks on GitHub pass.
2. **Neon:** set the largest computer size to 0.25 CU, then create the restricted user and the tables with [the four commands](NEON_POSTGRESQL_SETUP.md#steps-on-production).
3. **Render:** sign up without a card, New → Blueprint → this repository. Enter the [values for Render](ENVIRONMENT_VARIABLE_INVENTORY.md#api-render-later-aws).
4. **Domain:** connect `api.godevsflow.com` to Render, and make `godevsflow.com` the main address [in Vercel](VERCEL_DEPLOYMENT.md#domain).
5. Open the website, wait for the start, register a test business, make a sale.
6. Measure [`TRUST_PROXY`](RENDER_BACKEND_DEPLOYMENT.md#trust_proxy).
7. **Phone:** a test version with the Render address. It needs no website.

**Use invented data only.** There are no nightly backups yet, and Neon goes back 6 hours at most.

## When this plan ends

Each of these needs the owner's approval, and none happens by itself:

| Reason | Then |
|---|---|
| The first customer, also a free trial | Vercel's terms require another plan or host. Render and Neon need plans that do not stop |
| Tests are blocked by a used-up allowance | Wait for the next month, or decide |
| AWS credits are approved | [AWS with startup credits](AWS_STARTUP_CREDITS_MIGRATION.md) |

Prices of the paid plans, for that day: [hosting overview](TEMPORARY_HOSTING_ARCHITECTURE.md#cost-considerations).

## Decisions for the owner

1. **Files:** decided, Sevalla's object storage. Keep its public access off.
2. **Mail:** decided on 24 December 2026, Brevo's API over HTTPS, which Render Free does not block. 300 emails a day are free. Its records for the domain go to Cloudflare, next to those of Zoho, which keeps receiving the mail.
3. **Sentry.** Should it be built in? It would receive error details from our server.
4. Is Singapore acceptable for customer data later? For invented data it does not matter.
