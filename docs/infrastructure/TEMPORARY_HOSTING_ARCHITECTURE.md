# Temporary hosting, until AWS

For the owner and developers. Prepared on 24 December 2026. **Everything is prepared, nothing is deployed.**

> **Since 24 December 2026 the owner's rule is 0 US dollars a month.** For now, use the free plans as in [hosting without spending](ZERO_COST_HOSTING_PLAN.md). This page describes the setup **for customers**, which costs money and needs a new approval.

## In short

- The plan works: website on Vercel, API on Render, database on Neon. **Redis is not needed yet.**
- For customers, **buy `godevsflow.com` first**. Internal tests [work without it](VERCEL_DEPLOYMENT.md#without-a-domain).
- Expect about **65 US dollars a month** for the smallest setup that is suitable for customers, plus taxes, the domain, mail and files. **Not approved.**
- **Sevalla** needs only settings: the API's S3 storage works with it ([audit](SEVALLA_R2_AUDIT.md)). **Sentry**, also named in the plan, is not in the repository.

## The parts

```
Browser ──► godevsflow.com ──────► Vercel (finished files only)
   │
   └──────► api.godevsflow.com ──► Render, Singapore (one API)
Phone app ─────────▲                  │
Razorpay ──────────┘                  ├──► Neon, Singapore (PostgreSQL 18)
                                      ├──► private file bucket
                                      └──► mail account
```

| Part | Chosen | Current status | Guide |
|---|---|---|---|
| Website | Vercel | Prepared, no account | [Vercel](VERCEL_DEPLOYMENT.md) |
| API | Render, Singapore | `render.yaml` prepared, no account | [Render](RENDER_BACKEND_DEPLOYMENT.md) |
| Database | Neon, Singapore | Project exists and is empty. **Tested** | [Neon](NEON_POSTGRESQL_SETUP.md) |
| Redis | Upstash, only if needed | Not needed with one API instance | [Decision](UPSTASH_REDIS_DECISION.md) |
| Files | Sevalla | Bucket exists. Works by settings only; keys still to be entered | [Files](RENDER_BACKEND_DEPLOYMENT.md#files) |
| Monitoring | Sentry or what exists | **Neither exists.** For customers, start with an outside check of `/health`; on the free plans none, because it would keep them awake | [Render](RENDER_BACKEND_DEPLOYMENT.md#external-dependencies) |
| Phone app | Expo EAS | Settings exist; the store builds use `api.godevsflow.com` | [Release guide](../release/README.md) |

## What the audit found

| Finding | Consequence |
|---|---|
| The sign-in cookie works only inside one domain | `vercel.app` with `onrender.com` cannot sign in. The phone app can, because it does not use cookies |
| A sale asks the database about 120 times | API and database must be in the same region |
| The database never sleeps, because of checks every minute | Neon's free plan stops after about 16 days in a month |
| Render's free service sleeps and blocks email | Usable for internal tests since the apps wait for it; not for customers |
| Render empties the disk at each deployment | Uploads need a bucket before the first upload |
| Neon runs PostgreSQL 18, our tools were for 17 | Changed to 18 in CI, on servers and in the backup image. Development on 17 still works |
| No connection to one provider in the business code | Moving later needs no rewrite |

## Configuration required

[All settings and where they belong](ENVIRONMENT_VARIABLE_INVENTORY.md).

**Order for customers** (for the free test: [this order](ZERO_COST_HOSTING_PLAN.md#order-of-the-setup)):

1. Buy the domain. Open the accounts in the company's name, with two-step sign-in and a second person.
2. Merge to `main` after CI is green, including the job `image`.
3. Neon: paid plan, then the restricted user and the tables.
4. File bucket and mail account.
5. Render: first deployment, first setup, measure `TRUST_PROXY`.
6. DNS for `api`, then Vercel, then DNS for the website.
7. The [tests](#test-requirements).
8. Razorpay with live keys, only after its own test and the owner's approval.

### DNS

| Name | Type | Value from |
|---|---|---|
| `godevsflow.com` | A | Vercel |
| `www` | CNAME | Vercel |
| `api` | CNAME | Render |
| Mail (MX, SPF, DKIM, DMARC) | MX, TXT | The mail provider |

Vercel and Render make their certificates once the records are right. Details are in the [domain checklist](../launch/DOMAIN_PURCHASE_AND_SETUP_CHECKLIST.md); its server steps are for the AWS phase.

## External dependencies

Domain, Vercel, Render, Neon, file bucket, mail, later Razorpay, Apple and Google. Each needs an account of the owner. **None was opened or changed for this work**, except two temporary Neon test branches, which are deleted.

## Cost considerations

Prices read on the providers' pages on 24 December 2026, in US dollars a month, without taxes:

| | First test | With customers |
|---|---|---|
| Vercel Pro, one member | 20 | 20 |
| Render API | 7 | 25 |
| Neon Launch, smallest size | about 19 | about 19, more with load |
| Upstash | 0 | 0 |
| **Sum** | **about 46** | **about 64** |

Not included: domain, mail, storage in Neon and in the bucket, and Expo.

## Security concerns

- Each provider can see or stop part of the service. Two-step sign-in everywhere, and a list of who has access.
- The API gets the restricted database user only. The owner's address stays on a trusted computer.
- **Customer data will be in Singapore.** The privacy page must name the place and the providers before launch, after a lawyer has looked at it.
- Files, database and backups should not all be with one provider.

## Test requirements

A successful deployment is not proof that the service is ready. Before the first customer:

1. The tests in each guide, above all: `TRUST_PROXY`, uploads, email, Safari, live updates.
2. The speed of a sale, measured from a shop in India.
3. Simultaneous sales during a deployment.
4. A backup restored, and each way back practised once: [plan](DEPLOYMENT_ROLLBACK_PLAN.md).
5. A real Android phone and a real iPhone.

## Migration considerations

Later only the API moves: from Render to one EC2 server. Website, database, files and all addresses stay. See the [AWS plan](AWS_MIGRATION_PLAN.md).

## Decisions for the owner

1. Is Singapore acceptable for customer data?
2. Paid plans for Neon, Render and Vercel? For now: no. They come up again before the first customer.
3. ~~Is there a Sevalla bucket?~~ Yes, since 24 December 2026.
4. Who watches the service, and with which tool?
5. Where do nightly backups go?
