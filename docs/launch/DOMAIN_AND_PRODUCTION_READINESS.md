# Domain and production readiness

Checked on 24 December 2026 at commit `601b3ed`. The local corrections were made the same day on branch `launch/infra`. Line numbers below are those of the first check. Nothing was deployed or bought.

## Result: not ready

1. **No domain, server, website project, mailbox or sending account exists.**
2. **The images have never been built.** The faults that stopped them are corrected, and the same steps pass on a Mac. The CI job `image` must prove it with Docker.
3. **No backup destination and no monitoring are chosen.** The backup program exists, but nothing runs it and nobody would be told if the service went down.

The design is sound: one domain for the website and the API, a restricted database user, private storage, and settings that keep secrets out of Git. The missing parts are accounts and operation.

The practical steps for the owner are in the [domain checklist](DOMAIN_PURCHASE_AND_SETUP_CHECKLIST.md).

## Areas

"Ready in the repo" means the files are right as far as they can be read or tested on this computer. Docker and Nginx are not installed here.

| Area | State | Note |
|---|---|---|
| Domain | Needs an account | Not registered on 24 December 2026 |
| DNS | Needs an account | [Table](DOMAIN_PURCHASE_AND_SETUP_CHECKLIST.md#3-dns-records) |
| Website on Vercel | Needs an account | Settings are in `apps/web/vercel.json`. Gap 12 is open |
| API image | Must be tested | Gaps 1 and 2 are corrected. CI builds it in the job `image` |
| Production start file | Must be tested | `docker-compose.prod.yml`. Its syntax was checked with Docker Compose; it was never started |
| Nginx for the API | Must be tested | The file is right on reading. Run `nginx -t` on the server |
| HTTPS | Needs an account | Vercel for the website, Certbot for the API |
| Sign-in between website and API | Ready in the repo, must be tested in Safari | Gap 14 |
| Allowed websites (CORS) | Ready in the repo | Only the exact address. See [what is right](#what-was-found-right) |
| Real client address and rate limits | Ready in the repo | The production start file sets `TRUST_PROXY=1` |
| Uploads | Must be tested | Nginx allows 11 MB, the API 10 MB. Files are kept in a volume or a private bucket |
| Database steps and data separation | Ready in the repo | CI runs them in the right order on PostgreSQL 17 |
| First administrator and plans | Ready in the repo | `setup` starts from the built package. Prices must be filled in |
| Redis and jobs | Must be tested | The start file gives Redis a password and persistence |
| Email sending | Needs an account | Encryption is now required |
| Razorpay | Being built, needs an account | Gap 7 |
| Backups | Needs an account | The program is ready and was tested without Docker. A destination and a key are needed |
| Monitoring and error tracking | Missing | No such package is in the repository. Gap 4b |
| Logs | Owner decides | At most 200 MB for each container. How long to keep them is open |
| Automatic deployment | Missing | CI tests the code and builds the images; it does not deploy. Manual deployment is enough for the first launch |
| Links that open the phone app | Missing on purpose | Needs the Apple team ID and Google's signing fingerprint |
| Data location and log rules | Owner and lawyer | [Questions](#questions-for-the-owner) |

## Gaps, most serious first

**Done** means corrected on `launch/infra`. What Docker, Nginx or Vercel would have to show is listed under [what is not proven](#what-is-not-proven).

| State | Gaps |
|---|---|
| Done | 1, 2, 3, 4 (the program), 5, 6, 8, 9 (size), 11, 13, 15, 17, 18, and the three small ones |
| Open, code | 7 (payment work), 12 (website work) |
| Open, owner or operation | 4 (place, key, nightly task), 4b, 9 (how long), 10 (a named person) |
| Accepted | 14, 16 |

### Stops the launch

**1. The API image does not build.** `apps/api/Dockerfile:8-9` copies only `package.json` and then installs. The install runs `node scripts/maybe-generate.mjs` (`apps/api/package.json:21`), which is not there yet.
Proof: the same steps in an empty folder ended with `Cannot find module '…/apps/api/scripts/maybe-generate.mjs'`.
Fix: add `COPY apps/api/scripts/maybe-generate.mjs apps/api/scripts/` before line 9. With it, install, build and packaging all finished.
**Now:** done, and the build stops if the migration program is missing.

**2. The database step fails in the image.** Prisma's migration program is not in the package, because `pnpm-workspace.yaml:4-5` allows only `esbuild` to run its install step. Prisma then tries to download it at the first run. The image runs as the user `node` (`Dockerfile:24`), who may not write there.
Proof: in the package, with that folder read-only: `Can't write to …/@prisma/engines please make sure you install "prisma" with the right permissions`.
Fix: add `'@prisma/engines'` to `onlyBuiltDependencies`. With it, the same command got as far as looking for the database.
Also install `openssl` in both stages of the Dockerfile. Prisma needs it, and [assumes version 1.1 when it finds none](https://www.prisma.io/docs/orm/reference/system-requirements); this Debian version has 3. This last point was not tested, because it needs Docker.
**Now:** done, with `openssl` in both stages. The package migrated an empty PostgreSQL 17 twice; the second run changed nothing.

**3. There is no start file for production, and nothing tests the image.** `docker-compose.yml` is for development: `NODE_ENV: development` (line 47), default passwords (9, 10, 17, 19), Redis without a volume or password (29-33), no restart rule. `.github/workflows/ci.yml` never builds an image, which is why gaps 1 and 2 were not seen.
Fix: a separate `docker-compose.prod.yml` as [described below](#the-production-start-file), and a CI job that builds the image, runs the database step twice against PostgreSQL 17, starts the API and asks `/readyz`.
**Now:** done: `docker-compose.prod.yml`, `docker-compose.prod-db.yml`, templates in `infrastructure/production/`, and the CI job `image`. That job has not run yet.

**4. No automatic backup, no copy elsewhere, no encryption.** `scripts/db-backup.mjs` works and was proven locally ([record](../execution/DATABASE_BACKUPS.md)), but it needs `pg_dump`, and neither is in the API image. The files it writes are not encrypted. Losing the server today would mean losing every customer's data.
Fix: [backup plan](#backups).
**Now:** `scripts/ops-backup.mjs` makes, encrypts, copies, checks, deletes and restores. A full round, uploaded files included, was tested on this Mac. **It protects nothing until a destination, a key and the nightly task are set up.**

**4b. Nobody is told when it breaks.** There is no uptime check, no alert and no error collection.
Fix before launch: an outside uptime check. Error tracking can follow. [Monitoring plan](#monitoring).

### High

**5. Uploaded files cannot be saved, or are lost.** Without settings, files go to `/.data/documents` in the container (`apps/api/src/modules/documents/storage.ts:121`, working folder `/app`). The user `node` cannot create that folder, so uploads fail. If it could, a new version would delete the files. With `s3`, a missing bucket name is noticed only at the first upload (`storage.ts:101`).
Fix: use `DOCUMENT_STORAGE=s3`. Refuse to start in production without `S3_BUCKET`, or without `DOCUMENT_STORAGE_DIR` for local storage.
**Now:** done. The start file keeps local files in a volume, and the backup includes them.

**6. The API starts in production with wrong settings and says nothing.** `apps/api/src/config.ts`: `CORS_ORIGINS` falls back to `http://localhost:5173` (line 24), so no browser can sign in. `TRUST_PROXY` falls back to 0 (line 29), so all customers share one address, and 30 sign-in attempts in 15 minutes lock out everybody. `APP_PUBLIC_URL` may be empty (line 55), so links in emails do not work.
Fix: in production, refuse to start unless `CORS_ORIGINS` is given and uses `https`, and `TRUST_PROXY` and `APP_PUBLIC_URL` are given.
**Now:** done. It names everything that is missing, all at once, and stops.

**7. The Razorpay webhook needs the untouched message.** `apps/api/src/app.ts:87` turns every body into JSON before any route sees it. Razorpay's signature is made over the raw body: ["Do not parse or cast the webhook request body"](https://razorpay.com/docs/webhooks/validate-test/). There is also no setting for the webhook secret (`config.ts:73-74`).
Fix, for the payment work: mount the webhook with `express.raw` above line 87, add `RAZORPAY_WEBHOOK_SECRET`, store `x-razorpay-event-id` as unique, and answer within 5 seconds. Nginx passes the message on unchanged. The unfinished payment work already adds the setting and plans the address `/api/v1/webhooks/razorpay`.

**8. A website without the API address is published without a warning.** If `VITE_API_ORIGIN` is missing in Vercel, the site calls itself (`apps/web/src/lib/api.ts:22`), and `apps/web/vercel.json:13-18` answers with the home page and status 200. The site looks fine and nobody can sign in.
Fix: stop the build in `apps/web/vite.config.ts` when `VERCEL_ENV` is `production` and `VITE_API_ORIGIN` is not an `https` address.
**Now:** done.

**9. Logs can fill the disk.** The API logs every request with the client's IP address and browser. Docker's normal log file is [not rotated](https://docs.docker.com/engine/logging/configure/). A full disk also stops a database on the same machine.
Fix: a size limit in the start file, and a decided retention time.
**Now:** the size limit is done. The retention time is the owner's decision.

**10. Closed businesses are not erased by themselves.** The privacy page promises erasure after 30 days (`apps/web/src/home/legal.tsx:114`). It happens only when someone runs `purge-closed` ([known issue](../release/16-KNOWN-ISSUES.md)).
Fix for launch: a weekly task with a named person. It needs the owner's database address, so do not give it to the running API. Backups must also have an end date, or erased data stays in them.
**Now:** `infrastructure/production/godevsflow.cron` is an example that lists them every Monday, and the billing email gets one message when the 30 days of a business are over. **A person still erases each one.**

### Medium

**11. The website has no Content Security Policy.** `apps/web/vercel.json:29-45` sets three other headers. The API has its own policy.
Fix: start with `Content-Security-Policy-Report-Only`, test a payment, then enforce. [Proposed value](#proposed-content-security-policy).
**Now:** done, and binding since 26 December 2026. All browser journeys, signed-in pages too, passed with it, and Razorpay's real payment window opened. Pages with forms report one `script-src eval`: the checking library (zod) tests whether that is allowed and goes on without it. A real payment is not tested.

**12. The website publishes its source code.** `apps/web/vite.config.ts:16` has `sourcemap: true`, so anyone can read the original code of a private repository.
Fix: `sourcemap: false`.

**13. Mail may be sent without encryption.** `apps/api/src/modules/customization/delivery.adapters.ts:43-47` uses encryption only when the mail server offers it.
Fix: `requireTLS: true` when a user name is set, or use port 465 with `SMTP_SECURE=1`.
**Now:** done.

**14. Safari may end a sign-in after 7 days.** The cookie is meant to last 14 days (`apps/api/src/lib/auth-tokens.ts:65-71`). WebKit [limits cookies to 7 days](https://webkit.org/tracking-prevention/) when it judges that a subdomain is served from a third party's address. The website is on Vercel and the API elsewhere, so this can apply. Each visit renews the cookie, so it affects people who stay away for a week.
Fix: none for launch. Test it. CI tests only Chrome (`tests/e2e/playwright.config.ts:21`).

**15. Links from emails stay in Redis.** The last 500 finished and 1,000 failed jobs are kept (`apps/api/src/lib/jobs/queue.ts:127-128`) with their content. For `system.mail` that includes password links.
Fix: remove `system.mail` jobs as soon as they finish, and keep failed ones only briefly.
**Now:** done. Nothing of such a mail stays, whether it was sent or failed.

**16. Without Redis the API does not start.** It waits for Redis before it opens its port (`apps/api/src/server.ts:20-21`).
Fix: none in code. Start Redis first, use a restart rule, and watch `/health`.

**17. A normal stop can be cut short.** The API takes up to 15 seconds to finish (`server.ts:38`). Docker waits 10.
Fix: `stop_grace_period: 30s`.
**Now:** done in the production start file.

**18. Files that should stay out can enter the build.** `.dockerignore:4-5` covers `.env` only in the top folder, and `.claude/` is not listed. No such file exists in a subfolder today.
Fix: `**/.env`, `**/.env.*`, `!**/.env.example`, `.claude`.
**Now:** done.

### Low, all done

- `infrastructure/nginx/default.conf`, for the all-in-one image that is not planned, now forwards live updates at the right address and allows 11 MB.
- CI also runs on `launch/**`.
- [Doc 10](../10-deployment.md) now says that `MFA_ENCRYPTION_KEY` also protects the secrets of customers' own webhooks.

## What was found right

- **Sign-in cookie.** `HttpOnly`, `Secure` in production, `SameSite=Strict`, no domain, limited to the sign-in path. `godevsflow.com` and `api.godevsflow.com` count as the same site, so the browser sends it. A `*.vercel.app` preview cannot sign in, which is correct.
- **CORS.** Only the exact website address. `www` is not needed, because it redirects. Live updates use the same list.
- **Client address.** Nginx replaces `X-Forwarded-For` instead of adding to it, so a caller cannot invent an address.
- **Nginx.** Body limit, WebSocket headers and waiting times fit the API. Nginx collects slow uploads first, so the API's 30-second limit does not cut them.
- **Database.** Migrations, then data separation and rights, then the API as a restricted user. CI does this on every run. The API refuses a database session that is not UTC.
- **Secrets.** The API does not start in production without its three secrets. None is in the image. No `.env` file was ever committed; only the examples were.
- **First setup.** No default password and no default price. Only Starter and Growth can be created, so Professional cannot appear by accident.
- **HSTS** is already on in both places. See below.
- **New account links.** In the unfinished work seen today, the key is after `#` in the address, so it does not reach server logs.
- **Phone app.** The production build uses `https://api.godevsflow.com` and `com.godevsflow.app`.

### HSTS

HSTS tells a browser to use only HTTPS for a long time. It cannot be taken back quickly.

- Website: Vercel sends it [by default for two years](https://vercel.com/docs/cdn-security/encryption) on a custom domain, for that name only.
- API: `helmet` sends it for one year, for `api.godevsflow.com` and names below it.

So it begins with the first HTTPS visit. That is safe, because both have automatic certificates. **Do not add `includeSubDomains` or `preload` to the website** until every subdomain has worked with HTTPS for some months.

### Proposed Content Security Policy

It is in `apps/web/vercel.json` as `Content-Security-Policy`: browsers refuse everything else.

```
default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none';
form-action 'self' https://api.razorpay.com;
script-src 'self' https://checkout.razorpay.com;
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https:;
font-src 'self' data:;
connect-src 'self' https://api.godevsflow.com wss://api.godevsflow.com https://api.razorpay.com https://lumberjack.razorpay.com;
frame-src https://api.razorpay.com https://checkout.razorpay.com
```

We found no official list from Razorpay. These addresses were seen in use and are a starting point. Ask Razorpay, and test every payment method before enforcing.

## The production start file

Commands and settings: [doc 10](../10-deployment.md#production-on-one-server). Keep at least the last three images, named with their commit.

**Docker goes around the `ufw` firewall** for [published ports](https://docs.docker.com/engine/network/packet-filtering-firewalls/). Never publish 5432 or 6379. Use the provider's firewall as well.

A managed PostgreSQL 17 in India with point-in-time recovery is the safer choice: it takes over most of the backup work. The owner decides by price.

## First deployment

Do not go on when a check fails.

| # | Step | Check |
|---|---|---|
| 1 | Correct gap 7. CI is green, and its job `image` too | The image builds, migrates twice, answers `/readyz`, and restores a backup in CI |
| 2 | Buy the domain, set up the mailbox ([checklist](DOMAIN_PURCHASE_AND_SETUP_CHECKLIST.md)) | A test message arrives in both directions |
| 3 | Prepare the server: updates, sign-in by key only, firewall with 22, 80 and 443, Docker, Nginx, Certbot | From outside, 4000, 5432 and 6379 are closed |
| 4 | Create the database, the restricted user, Redis and the private bucket | `SHOW TimeZone` gives UTC. The bucket is not public |
| 5 | Put the secrets on the server. Keep a copy in the password manager | Only the administrator can read the file |
| 6 | Run `migrate`: `prisma migrate deploy`, then `apply-rls.mjs` | It ends with a line that counts the protected tables. A second run changes nothing |
| 7 | Take a backup and restore it into an empty database | `verify` says that every table matches |
| 8 | Start the API | On the server, `curl http://127.0.0.1:4000/health` shows `database` up, `redis` up, `jobs` redis |
| 9 | DNS for `api`, Nginx file, Certbot | `https://api.godevsflow.com/readyz` is ready. `sudo certbot renew --dry-run` passes |
| 10 | Run `setup` with the approved prices, **without** `--publish` | The first administrator signs in **at once** and links the authenticator app. Until then, anyone with the password could |
| 11 | Website on Vercel with `VITE_API_ORIGIN`, then its DNS | The home page opens. `www` leads to the main address |
| 12 | Sign in, reload, sign out, upload, live kitchen screen; Chrome, Safari on Mac and iPhone, Android | All work |
| 13 | Email: confirmation and new password to Gmail, Outlook and Yahoo | SPF, DKIM and DMARC pass |
| 14 | Razorpay in **test mode**: paid, failed, repeated message, wrong signature. Best on a separate test server | One activation only. The wrong signature is refused. Afterwards no test key and no `RAZORPAY_ALLOW_TEST_KEY=1` remain |
| 15 | Switch on monitoring and stop the API for a minute | The alert reaches a person |
| 16 | Go back to the previous image once, then forward | Both work with the same database |
| 17 | Publish Starter and Growth in the platform console | A new customer can start the trial. Professional is not shown |

The first administrator needs the website from step 11 to sign in. Do steps 10 and 11 in one sitting, or leave step 10 until the website works.

## Later versions

1. CI is green. Build the image with the commit as its name.
2. Back up the database and check the backup.
3. Run `migrate` with the new image.
4. Replace the API. Check `/health` and sign in.
5. Deploy the website.

**Expect an interruption of some seconds to a minute** at step 4 with one API container. Live screens reconnect. Do it outside shop hours. To avoid the gap, a second container on port 4001 and a switch in Nginx would do, but this is not needed for the first launch. Live updates are not shared between two API containers ([doc 10](../10-deployment.md)), so do not keep two running.

## Going back

| What failed | Do this |
|---|---|
| Image build or CI | Nothing. The old version keeps running |
| `migrate` | Do not start the new API. The old one keeps running. Read the message; correct it with a new migration |
| The new API | Start the previous image. This works while migrations only add things. Each release must say so |
| Website | In Vercel, promote the previous deployment |
| Data was damaged | Stop the API, keep a copy of the current state, restore the last good backup into a **new** database, verify, switch over. Everything entered since that backup is lost, so the owner decides |
| Payments | Switch off online payment, not the webhook. Compare with Razorpay's list before switching on again |

Restoring on a new server: create the user `gdf_app` first. The backup contains its rights, and the restore stops without it.

More: [incident plan](../release/15-ROLLBACK-AND-INCIDENT-PLAN.md), [going back with the domain](../domain-migration/ROLLBACK_PLAN.md).

## Backups

| Item | Plan |
|---|---|
| What | The database, the bucket or file folder, and the settings with their secrets. **Keep the secrets apart from the backups** |
| How often | Daily at night. With point-in-time recovery, minutes can be restored. With a daily copy alone, up to a day's sales can be lost |
| Tool | `ops backup` in the image `godevsflow-ops`. Example for the nightly task: `infrastructure/production/godevsflow.cron` |
| Encryption | Before the file leaves the server, with `age`. Make the key pair on another computer and keep the secret key in two safe places. **Without it no backup can be opened** |
| Where | Another provider or account, in India if the owner decides so. If the server may only add files there, set `BACKUP_KEEP_DAYS=0` and let the destination delete old ones |
| How long | Recommended: 30 days, then deleted (`BACKUP_KEEP_DAYS`). This also keeps the promise about closed businesses |
| Files | Versioning in the bucket, with old versions deleted after 30 days |
| Alarm | `BACKUP_PING_URL` tells a monitor that a backup succeeded. The monitor warns when nothing came for 26 hours |
| Test | Restore on another machine before launch and every three months. Write down how long it took |

## Monitoring

| Watch | How | Alarm |
|---|---|---|
| `https://api.godevsflow.com/health` | Outside service, every minute | Two failures in a row |
| `https://godevsflow.com` | The same service | The same |
| Certificates and domain | The same service, and the registrar's email | 14 and 60 days before the end |
| Disk, memory, processor | The server provider | Disk above 80% |
| Backup | A sign of life after each backup | Missing for 26 hours |
| Errors in the API | Log lines with level 50 or 60. Error tracking later | Any `tenant isolation violation`, at once |
| Failed jobs and mails | Log lines `job failed` and `mail refused` | Look every day in the first weeks |
| Razorpay webhook | Razorpay switches it off [after 24 hours of failures](https://razorpay.com/docs/webhooks/best-practices/) and writes to the alert address | At once |

Name one person and one substitute. If an error tracker is chosen, it must not receive customer data, and the privacy page and store answers change.

## Secrets

| Secret | If it leaks or is changed |
|---|---|
| `JWT_SECRET` | Replace it. Access keys and signed file links stop working; browsers and phones get new ones by themselves |
| `PLATFORM_JWT_SECRET` | The same for staff |
| `MFA_ENCRYPTION_KEY` | Every staff member links the authenticator again (`mfa-reset`). Secrets of customers' webhooks must be made again |
| Database password | Change it in PostgreSQL and on the server, then restart the API |
| `RAZORPAY_KEY_SECRET` | Make a new key in Razorpay, change it on the server, switch the old one off |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay signs repeated old messages with the [old secret](https://razorpay.com/docs/webhooks/validate-test/). Plan for that when changing it |
| `SMTP_PASS`, storage keys | Make a new one, change it, remove the old one |

Changing `JWT_SECRET` does not end sessions, because the sign-in cookie is checked in the database. After a theft, end the sessions as well. The repository was public until December 2026, so use only new values.

## Questions for the owner

1. **Where is the data kept?** Recommended: server, database, files and backups in India. Vercel serves the public website from many countries; customer records do not pass through it. Email, error tracking and payments have their own locations. The privacy page must match.
2. **How long are logs kept?** India's CERT-In directions of 2022 ask for [180 days of logs and a report of certain incidents within six hours](https://www.azbpartners.com/bank/cert-in-directions/). The data protection rules of 2025 speak of [at least one year for certain logs](https://www.khaitanco.com/sites/default/files/2025-11/ERGO%20-%20Digital%20Personal%20%20Data%20Protection%20Rules%20-%2015%20November%202025.pdf), with most duties starting 18 months after publication. These are law firms' summaries. **A lawyer must say what applies.**
3. **How much data may be lost, and how long may the service be down?** This decides between a daily backup and a managed database.
4. **Who is on call,** and who replaces them?
5. **Which providers** for server, storage, sending and monitoring?

## What is not proven

Tested on this Mac without Docker, with a separate temporary PostgreSQL 17 and Redis: the packaged API migrated twice, started in production mode, answered `/readyz` and `/health`, and stopped cleanly. A backup was encrypted, copied, compared and restored with its files.

Still to be shown:

- **A real image build**, and with it `openssl`, the Linux migration program, and the Debian versions of `age` and `rclone`. The CI job `image` does this at its first run.
- The production start file on a real server, and its cron example.
- A backup to a real destination. Only a local folder was used.
- Nginx. The CI job checks the files with `nginx -t`; Certbot changes them later on the server.
- Vercel, DNS, sending email and Razorpay.
- The security policy on signed-in pages and during a payment.
- Safari and real phones.
