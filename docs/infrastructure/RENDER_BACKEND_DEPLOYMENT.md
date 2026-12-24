# API on Render

For the person who sets up the hosting. Prepared on 24 December 2026. **Nothing has been deployed.** A successful deployment alone does not make the service ready for customers; see [test requirements](#test-requirements).

## Current status

| Part | State |
|---|---|
| `render.yaml` in the repository | Ready, and valid against Render's published format |
| Image `apps/api/Dockerfile` | Built, started and checked by GitHub's `image` job on 24 December 2026 |
| Database | [Ready on Neon](NEON_POSTGRESQL_SETUP.md): tables, restricted user, demo data |
| Render account | Does not exist |

## Configuration required

`render.yaml` sets: Docker, **the free plan**, region Singapore (where the database is), one instance, health check, 30 seconds for a clean stop, and **no automatic deployment**. It fits Render's published format; whether Render accepts every line on a free service shows at the first try. Render asks for the secret values once; [the inventory](ENVIRONMENT_VARIABLE_INVENTORY.md) explains each.

### First deployment, in this order

1. Prepare the database: [Neon setup](NEON_POSTGRESQL_SETUP.md). The API does not start without its tables.
2. Files: enter the values of a private bucket ([below](#files)), or `no-bucket-yet` for `S3_BUCKET`. The API then runs, and uploads fail with an error; tested here on 24 December 2026.
3. In Render: New → Blueprint → this repository. Enter the values it asks for. For `TRUST_PROXY`, enter `1` for now.
4. Copy `MFA_ENCRYPTION_KEY` from Render to a safe place outside Render. If it is lost, staff cannot sign in.
5. Wait for "Live", then open `https://<service>.onrender.com/health`. It must say `"status":"ok"` and `"database":"up"`.
6. Measure `TRUST_PROXY` ([below](#trust_proxy)).
7. Not needed while [demo data](NEON_POSTGRESQL_SETUP.md#demo-data) is in the database. On an empty one, first setup from a trusted computer: `pnpm platform:setup --catalogue <file>`, with the API's `DATABASE_URL` set for that one command. The plans stay hidden until they are published.
8. Add `api.godevsflow.com` as a custom domain in Render, and enter the CNAME that Render shows at Cloudflare, where the domain is managed, as "DNS only". The website is already built for this address. Do this before anybody signs in.

**Every later version:** backup → `hosted-db.mjs migrate` → "Manual Deploy" in Render → check `/health` → deploy the website.

### TRUST_PROXY

It tells the API how many proxies stand in front of it. Render does not publish the number.

- **Too low:** all customers seem to come from one address and share one limit on sign-in attempts.
- **Too high:** an attacker can invent an address and try passwords without limit.

To measure it:

1. Sign in, and look at the address in the audit log. It must be your own public address.
2. Send a request with an invented one, `curl -H 'X-Forwarded-For: 203.0.113.9' …`, to an action that is logged. The log must **not** show `203.0.113.9`.
3. Raise the number by one until both are true. Repeat this after adding the custom domain.

Without a domain, requests of the website pass Vercel **and** Render, those of the phone only Render. The number can fit only one of them. Choose the lower one: too low is a nuisance, too high is a security fault.

### Files

A Render service starts with an empty disk after every deployment, and on the free plan after every sleep, so uploads must go to a bucket: `DOCUMENT_STORAGE=s3`.

**Sevalla is not free:** it asks for a card and [has no free allowance](https://docs.sevalla.com/billing/pricing).

**The task says to keep the existing Sevalla storage. There is none in this repository:** no code, no settings and no address of Sevalla. What exists is an adapter for any S3-compatible store. Sevalla's object storage is one, so it needs only settings and no new code:

| Setting | Value for Sevalla |
|---|---|
| `S3_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` |
| `S3_REGION` | `auto` |
| `S3_BUCKET`, both keys | From the bucket's page. Keep public access off |

It was tested only with a stand-in, never with a real Sevalla bucket. Upload, download and delete one file before launch. If a Sevalla bucket exists elsewhere, only its settings are needed.

### Behaviour

| Topic | How it is handled |
|---|---|
| Health check | `/healthz`. The API only starts listening once the database answers. `/health`, for outside monitoring, also checks the database |
| Why not `/readyz` | Render restarts a service after 60 seconds of failed checks. During a database outage that would only add restarts |
| Clean stop | On `SIGTERM` it finishes running requests and jobs within 15 seconds. Render waits up to 30 |
| Long requests | The API stops reading a request after 30 seconds. Large exports run in the background |
| Logs | JSON on standard output. Passwords, cookies and sign-in tokens are blacked out. Client addresses are included |
| Live updates | WebSockets; Render supports them. They break at each deployment and connect again |

## External dependencies

Render account, Neon, the file bucket, a mail account, the domain, and later Razorpay.

**Monitoring:** no Sentry or other monitoring is in the repository. For customers, use an outside check that asks `/health` every five minutes and alerts a person. **Not on the free plan:** it would keep the API and the database awake. Error tracking is a separate decision, because it would send error details to one more company.

## Cost considerations

Prices from Render's pages on 24 December 2026, in US dollars:

| Item | Price |
|---|---|
| **Free instance** (in `render.yaml`) | 0. **For internal tests only.** It sleeps after 15 minutes, takes about a minute to start and blocks the usual mail ports. [All limits](FREE_TIER_LIMITATIONS.md) |
| 0.5 CPU, 512 MB (`0.5c-512mb`) | 7 a month. Does not sleep. Right after its start the API used about 330 MB on a Mac, which leaves little for exports and pictures |
| 1 CPU, 2 GB (`1c-2g`) | 25 a month. Suggested before the first customer. **Needs the owner's approval** |
| Workspace | Free (Hobby) to start. Pro is 25 a month and keeps logs for 14 days instead of 7 |

## Security concerns

- **Never add the database owner's address to Render.** The separation of customers does not apply to the owner. Migrations run from a trusted computer.
- Two-step sign-in for the Render account. Everybody with access can read all secrets.
- Logs are kept for 7 days on the free workspace. Whether Indian rules require longer is a question for a lawyer.
- Neon's address can be reached from the internet. Fixed outgoing addresses, which would allow a block list, cost extra on Render.

## Test requirements

1. The CI job `image` is green.
2. Free plan: leave it alone for 20 minutes, then sign in. It must work with one click after about a minute. Paid plan: `/health` for 24 hours without a restart; memory stays below 80 percent.
3. `TRUST_PROXY` measured as above.
4. Sign-in, a sale, a return, an export, an upload, an email.
5. Deploy again **during** a sale. The sale is saved exactly once.
6. Time from Render to Neon: `/health` answers in a few milliseconds more than `/healthz`. This can only be measured there.

**Before the domain exists:**

- *Phone:* a preview build with `EXPO_PUBLIC_API_URL=https://<service>.onrender.com` can sign in, because the phone does not use cookies.
- *Website:* through Vercel, as in [without a domain](VERCEL_DEPLOYMENT.md#without-a-domain). Or from a developer's computer: `GDF_API_TARGET=https://<service>.onrender.com pnpm dev:web`. Neither has been tried with Render yet.

## Migration considerations

Only `render.yaml` belongs to Render. The image, the settings and the commands are the same on AWS. See the [AWS plan](AWS_MIGRATION_PLAN.md).
