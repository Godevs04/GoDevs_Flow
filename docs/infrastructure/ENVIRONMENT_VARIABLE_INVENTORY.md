# Settings and secrets: what belongs where

For the person who sets up the hosting. Checked against the code on 24 December 2026. No values are listed here, and none may be added.

## In short: one file for each part

| Part | On your computer | Hosted | How many settings |
|---|---|---|---|
| **Backend** (API) | `apps/api/.env`, or the `.env` in the root as today | Render → Environment | Many, with secrets |
| **Frontend** (website) | None needed | Vercel → Environment Variables | **One:** `VITE_API_ORIGIN` |
| **Phone app** | `apps/mobile/.env.local`, only for a real phone | `eas.json`, or Expo → Environment variables | **One:** `EXPO_PUBLIC_API_URL` |

Examples to copy: `apps/api/.env.example`, `apps/web/.env.example`, `apps/mobile/.env.example`.

**The `.env` in the root holds backend settings only.** It only looks like one file for everything. **Never upload it to Vercel, and do not copy it to Render as a whole:** its values are for your computer.

To give the backend its own folder as well, move the file once: `mv .env apps/api/.env`. This is optional. The API reads both places; when both exist, `apps/api/.env` wins.

**About a file such as `apps/web/.env.prod`:** it is useful as your own note, but nothing reads it. The build tool only knows the name `.env.production`, and git ignores both, so Vercel never receives them. Type the value into Vercel itself.

### The names in your `.env` today, sorted

| Names | Render | Vercel | Expo |
|---|---|---|---|
| `NODE_ENV`, `DATABASE_URL`, `JWT_SECRET`, `PLATFORM_JWT_SECRET`, `MFA_ENCRYPTION_KEY`, `CORS_ORIGINS`, `APP_PUBLIC_URL`, `TRUST_PROXY`, `DOCUMENT_STORAGE`, `S3_…` | Yes, **with new values** | No | No |
| `BREVO_API_KEY`, `SMTP_…`, `RAZORPAY_…`, `WHATSAPP_…` | Yes, when the function is used. For tests only test keys | No | No |
| `BUSINESS_TIMEZONE`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`, `DEPLOYMENT_MODE`, `LOG_LEVEL`, `AUTH_RATE_LIMIT`, `REGISTER_RATE_LIMIT`, `API_RATE_LIMIT`, `JOBS_WORKER`, `JOBS_REST_AFTER_MINUTES`, `REDIS_URL`, `API_DOCS` | Leave out: the defaults are right (`render.yaml` sets the time zone) | No | No |
| `PORT` | Leave out: Render sets it | No | No |
| **`DATABASE_MIGRATE_URL`** | **Never:** it opens every customer's data | No | No |
| `SEED_PASSWORD` | Never: demo accounts only | No | No |
| `PAYMENT_MAX_AMOUNT_INR` | No. Nothing in the code reads it, so it can be deleted | No | No |

### Values for the free test

The domain is connected since 24 December 2026, so the final addresses are used from the start.

| Host | Name | Value |
|---|---|---|
| Vercel, Production | `VITE_API_ORIGIN` | `https://api.godevsflow.com` |
| Render | `DATABASE_URL` | From `hosted-db.mjs role`, never from `.env.neon` |
| Render | `CORS_ORIGINS` | `https://godevsflow.com,https://www.godevsflow.com` |
| Render | `APP_PUBLIC_URL` | `https://godevsflow.com` |
| Render | `TRUST_PROXY` | `1`, then [measure](RENDER_BACKEND_DEPLOYMENT.md#trust_proxy) |
| Render | `S3_BUCKET` | `no-bucket-yet` |
| Render | Everything else it asks for | Leave empty |
| Expo, environment `preview` | `EXPO_PUBLIC_API_URL` | `https://api.godevsflow.com` |

## Current status

The names below are complete for the hosted API, the website and the phone app. **No hosted value exists yet except Neon's**, which are in `.env.neon` on the owner's computer (not in Git). In production the API names every missing required setting and does not start.

## API (Render, later AWS)

**Secret** means: only in the provider's secret settings and one safe copy.

| Name | Secret | Required | Value or source |
|---|---|---|---|
| `NODE_ENV` | | yes | `production` |
| `DATABASE_URL` | **yes** | yes | Restricted user `gdf_app`, Neon's **pooled** address |
| `JWT_SECRET`, `PLATFORM_JWT_SECRET` | **yes** | yes | Two different ones. Render makes them |
| `MFA_ENCRYPTION_KEY` | **yes** | yes | Render makes it. **Keep a copy elsewhere.** If lost, staff cannot sign in and customers' webhook secrets are unreadable |
| `CORS_ORIGINS`, `APP_PUBLIC_URL` | | yes | `https://godevsflow.com`; for the free test the website's address on Vercel |
| `TRUST_PROXY` | | yes | [Measured on Render](RENDER_BACKEND_DEPLOYMENT.md#trust_proxy); `1` behind Nginx on AWS |
| `DOCUMENT_STORAGE` | | yes | `s3` |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT` | | yes | From the file bucket |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | **yes** | yes | From the file bucket. For this bucket only |
| `BREVO_API_KEY` | **yes** | for launch | Sends all emails, over HTTPS. Without it nobody can confirm an address or choose a new password. Details: [settings for files and email](STORAGE_AND_EMAIL_ENVIRONMENT_VARIABLES.md) |
| `SMTP_FROM` | | for launch | The sender: `GoDevsFlow <hi@godevsflow.com>` |
| `MAIL_DAILY_LIMIT` | | | `300` on Brevo's free plan |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | `SMTP_PASS` | | Only for another mail server instead of Brevo's API |
| `RAZORPAY_KEY_ID` | | for paid plans | `rzp_live_…` |
| `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | **yes** | for paid plans | Razorpay dashboard |
| `DATABASE_POOL_MAX` | | no | `10` in `render.yaml`; the default is 20 |
| `BUSINESS_TIMEZONE` | | no | `Asia/Kolkata` |
| `PORT` | | no | Set by Render |
| `REDIS_URL` | **yes** | no | Empty. [Why](UPSTASH_REDIS_DECISION.md) |
| `WHATSAPP_TOKEN` | **yes** | no | Empty until WhatsApp messages are set up |
| `RAZORPAY_ALLOW_TEST_KEY` | | no | Never on the live server: plans would start without real money |

Limits and rarely changed settings are in [doc 10](../10-deployment.md#environment).

## Website (Vercel)

| Name | Secret | Where | Value |
|---|---|---|---|
| `VITE_API_ORIGIN` | no, public | Production only | `https://api.godevsflow.com`; without the domain the website's own address |

## Phone app (Expo EAS)

| Name | Secret | Value |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | no, public | In `eas.json` for store builds: `https://api.godevsflow.com`. For a preview build, set it in EAS's `preview` environment |
| `APP_ENV` | no | Set by `eas.json` |

## Only on a trusted computer

| Name | Secret | Use |
|---|---|---|
| `DATABASE_URL_UNPOOLED` in `.env.neon` | **yes** | Database **owner**, direct address: migrations and backups. **Never on Render, Vercel or in GitHub** |
| `BACKUP_AGE_IDENTITY_FILE` | **yes** | Opens encrypted backups |

`DATABASE_URL` in `.env.neon` also belongs to the owner. **Do not copy it to Render.** The right address is made by `hosted-db.mjs role`.

## GitHub

No secret is needed today. CI uses made-up passwords on throw-away databases.

## External dependencies

Neon, Render, Vercel, Expo, the file bucket, the mail account, Razorpay.

## Cost considerations

None for the settings themselves.

## Security concerns

- Different values for every environment. Never reuse a value from a developer's `.env`.
- The repository was public until December 2026. Use only newly made secrets.
- After somebody leaves, or after a suspected leak, change the secrets they could read.

| Changed | Effect |
|---|---|
| `JWT_SECRET` | People get a new short-lived token by themselves. It does not end their sessions |
| `MFA_ENCRYPTION_KEY` | Every staff member sets up two-step sign-in again; customers make new webhook secrets |
| `gdf_app` password | Change it in the database and on the server, then restart. A short interruption |

## Test requirements

- Start the API without one required setting: it must stop and name it. CI does this in the job `image`.
- Search the published website files for `postgres://`, `rzp_live`, and `SECRET`: nothing may be found except Razorpay's public key, if at all.

## Migration considerations

On AWS the same names go into `/etc/godevsflow/api.env` ([template](../../infrastructure/production/api.env.example)). **Take over `MFA_ENCRYPTION_KEY` and both token secrets unchanged.** Only `TRUST_PROXY`, and perhaps `REDIS_URL`, change.
