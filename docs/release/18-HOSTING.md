# 18 · Hosting

**Status: planned, nothing is deployed.** Tested on one computer with the website and API on separate addresses: sign-in, reload, live updates and all 24 browser tests pass. The Docker images have never been built.

| Part | Address | Where |
|---|---|---|
| Website and web app | `https://godevsflow.in` | Vercel |
| API | `https://api.godevsflow.in` | A virtual machine, behind Nginx |
| Database, Redis | Private | The same machine or a managed service. Never open to the internet |

Both addresses must stay under `godevsflow.in`. The sign-in cookie is not sent between different domains, so Vercel's own `*.vercel.app` addresses cannot sign in.

## 1. Domain

1. Register `godevsflow.in`. It is still available.
2. Point `godevsflow.in` to Vercel with the records Vercel shows. Redirect `www` to it.
3. Point `api.godevsflow.in` to the machine's fixed IP address (an A record).
4. Set up email for `hi@godevsflow.in`.

## 2. API machine

1. Use a current Linux with Docker. Open only ports 22, 80 and 443.
2. Build the image with `apps/api/Dockerfile`, and publish it on `127.0.0.1:4000` only.
3. Use PostgreSQL 17 with its time zone set to UTC. Run the migration step in [doc 10](../10-deployment.md) before starting the API.
4. Copy `infrastructure/nginx/api.godevsflow.in.conf` to `/etc/nginx/conf.d/`, then run `sudo certbot --nginx -d api.godevsflow.in`.
5. Set these values on the machine, never in Git. [Doc 10](../10-deployment.md) lists the rest.

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | The restricted `gdf_app` user |
| `JWT_SECRET`, `PLATFORM_JWT_SECRET` | Two different new secrets |
| `MFA_ENCRYPTION_KEY` | A third new secret, for staff two-step sign-in |
| `CORS_ORIGINS` | `https://godevsflow.in` |
| `APP_PUBLIC_URL` | `https://godevsflow.in` |
| `TRUST_PROXY` | `1` |
| `REDIS_URL` | Your Redis address |
| `DOCUMENT_STORAGE` | `s3` with a private bucket, or `local` with a backed-up disk |

6. Back up the database every day to another place, and test restoring it once.

Do not run `docker-compose.yml` as it is: it is for development and has default passwords. Do not load demo data.

## 3. Website on Vercel

| Setting | Value |
|---|---|
| Root directory | `apps/web` |
| Environment variable (Production) | `VITE_API_ORIGIN` = `https://api.godevsflow.in` |

`apps/web/vercel.json` sets the rest. Vercel's free Hobby plan is for non-commercial use, so check which plan you need.

## 4. Check before telling anyone

- `https://api.godevsflow.in/readyz` says ready.
- Sign in on the website, reload, and stay signed in.
- Upload and download a document.
- `/privacy`, `/terms`, `/contact` and `/delete-account` open in a private window.
- Create the [reviewer accounts](11-REVIEWER-ACCOUNT-HANDOVER.md).

The production app is already set to use `https://api.godevsflow.in`. Preview builds need their own test server: set `EXPO_PUBLIC_API_URL` for `preview` in the Expo project.
