# Buying and setting up `godevsflow.com`

For the owner, with a developer beside you. **Do the steps in order.** Nothing here has been done yet. The domain was not registered on 24 December 2026.

Who does it: **O** = owner, **D** = developer.
Never put a password or key in email, chat, a screenshot or Git. Use a password manager.

## 1. Before buying

- [ ] **O** Decide which company owns the domain, and which email address the registrar writes to. **Use an address that does not end in `godevsflow.com`**, or you lose access when the domain has a problem.
- [ ] **O** Choose a registrar that offers two-step sign-in, a transfer lock, automatic renewal, hidden contact details and free choice of DNS records.
- [ ] **O** Compare the price of **renewal**, not only of the first year.
- [ ] **O** Ask a lawyer or search the Indian trade mark register: may the name be used?
- [ ] **O** Look the name up only at the registrar where you will buy it, and buy it at once. Check the spelling letter by letter: **g-o-d-e-v-s-f-l-o-w**.

## 2. Buying

- [ ] **O** Open the account in the company's name, not in the name of an employee or agency.
- [ ] **O** Buy `godevsflow.com`. Several years lower the risk of forgetting it.
- [ ] **O** Consider `godevsflow.in` as well, as protection. `godevsflow.co.in` and `godevsflow.app` are optional. They are not needed for the launch.
- [ ] **O** **Open the registrar's verification email the same day.** A domain can be [switched off after 15 days](https://support.dnsimple.com/articles/icann-domain-validation) if the address is not confirmed.
- [ ] **O** Switch on two-step sign-in. Keep the recovery codes in the password manager and on paper.
- [ ] **O** Switch on automatic renewal, with a card that stays valid. Put a reminder in the calendar 60 days before the end.
- [ ] **O** Switch on the transfer lock and the hiding of contact details.
- [ ] **O** Give a second trusted person their own access.
- [ ] **O** Save the invoice and a picture of the page that shows the company as owner.
- [ ] **O** You need no website builder, paid certificate or "SEO package" from the registrar.

**Go on only when the domain is visible in the company's account.**

## 3. DNS records

DNS tells the internet where each part is. Enter the records at the registrar, or wherever the DNS is managed. Do not change the name servers unless you decide to move everything.

During the launch set the time to live (TTL) to 300 seconds. Raise it to 3600 after two calm weeks.

| Name | Type | Value: where it comes from | For | When |
|---|---|---|---|---|
| `@` (`godevsflow.com`) | A | Vercel → project → Settings → Domains | Website | Step 5 |
| `www` | CNAME | The same page. [Each project has its own value](https://vercel.com/docs/domains/working-with-domains/add-a-domain) | Redirect to the main address | Step 5 |
| `api` | A | The server provider: fixed IPv4 address of the server | API | Step 4 |
| `api` | AAAA | The server provider. **Only if** the server and Nginx use IPv6. The present Nginx file does not | API | Leave out |
| `@` | MX | The mailbox provider. Often several lines | Receiving email | Step 6 |
| `@` | TXT, begins `v=spf1` | The mailbox and sending providers, joined in **one** record | SPF | Step 6 |
| Given by the provider | TXT or CNAME | Each provider that sends for you | DKIM | Step 6 |
| `_dmarc` | TXT | See step 6 | DMARC | Step 6 |
| Given by the sending service | MX, TXT or CNAME | The sending service, if it asks for a return address | Bounced email | Step 6 |
| `@` | CAA, optional | `letsencrypt.org`, and the others Vercel uses. See step 4 | Who may issue certificates | After everything works |
| `@` or as shown | TXT | Google Search Console | Proof of ownership | After launch |

- **Copy values. Never type an IP address or key from memory or from an example.**
- Delete the registrar's parking records for `@` and `www`. Two different records for one name cause faults.
- Never add a record for the database or Redis.
- Some registrars add the domain by themselves. Then write `api`, not `api.godevsflow.com`.
- [ ] **D** Save a copy of all records before and after each change.

## 4. API address and certificate

The API must be running on the server first. See [first deployment](DOMAIN_AND_PRODUCTION_READINESS.md#first-deployment).

- [ ] **O** In the server account: company name, two-step sign-in, a fixed IP address, a city in India if you decided so.
- [ ] **O** or **D** Add the `api` record.
- [ ] **D** `dig +short api.godevsflow.com` shows the server's address.
- [ ] **D** Put `infrastructure/nginx/api.godevsflow.com.conf` in `/etc/nginx/conf.d/`. Run `sudo nginx -t`, then reload Nginx.
- [ ] **D** `sudo certbot --nginx -d api.godevsflow.com`. Port 80 must be open, and [stay open for renewals](https://eff-certbot.readthedocs.io/en/stable/using.html). Enter an email address that people read.
- [ ] **D** `sudo certbot renew --dry-run` succeeds. `systemctl list-timers` shows the renewal.
- [ ] **D** `https://api.godevsflow.com/readyz` says ready. `http://` leads to `https://`.

**Nobody signs in before HTTPS works.**

Optional CAA records allow only named certificate authorities. A wrong one blocks renewal, so leave them out at first. Vercel uses [Let's Encrypt, then Google Trust Services and ZeroSSL](https://vercel.com/docs/domains/working-with-ssl). Let's Encrypt's value is [`letsencrypt.org`](https://letsencrypt.org/docs/caa/). Take the others from Vercel's help page on that day.

## 5. Website and redirects

- [ ] **O** Open a Vercel account for the company with two-step sign-in. The free plan is for [non-commercial use only](https://vercel.com/terms), so it is enough for internal tests only. Before the first customer the website needs a plan that allows commercial use. That costs money and needs your approval.
- [ ] **D** Connect the repository. Root directory: `apps/web`.
- [ ] **D** Set `VITE_API_ORIGIN` = `https://api.godevsflow.com` for **Production**, then deploy. A later change needs a new deployment.
- [ ] **O** Decide how versions go live. By default [every push to the production branch](https://vercel.com/docs/domains/working-with-domains/deploying-and-redirecting) publishes the website at once, even if the API is not ready for it.
- [ ] **D** Add `godevsflow.com` and `www.godevsflow.com` to the project. **Vercel recommends `www` as the main address. Choose `godevsflow.com`**, because sign-in is set up for it.
- [ ] **O** or **D** Add the records Vercel shows. Wait until both names are marked as correct. Vercel makes the certificates itself.
- [ ] **D** Set the redirect from `www` only in Vercel's domain page. A second one in `apps/web/vercel.json` sent visitors in circles on 24 December 2026 and was removed.

HSTS, which forces HTTPS, starts by itself on both addresses. Do not add `preload` or `includeSubDomains`. [Why](DOMAIN_AND_PRODUCTION_READINESS.md#hsts).

## 6. Email

People must receive mail at `hi@godevsflow.com`, and mail from the product must not land in spam. Background: [email plan](../domain-migration/EMAIL_AND_DELIVERABILITY_PLAN.md).

- [ ] **O** Choose the mailbox provider. Create `hi@godevsflow.com` with two-step sign-in. Name who reads it every working day.
- [ ] **O** Choose the sending service for messages from the product. It must offer DKIM for your domain, a list of bounced messages and SMTP.
- [ ] **O** or **D** Add the MX records. Send a message in both directions.
- [ ] **D** **SPF:** one record that names every sender, ending in `~all`. **Two SPF records make both invalid.**
- [ ] **D** **DKIM:** add each provider's key, then switch signing on at the provider.
- [ ] Wait **48 hours**. Google [asks for this](https://knowledge.workspace.google.com/admin/security/recommended-dmarc-rollout) before DMARC.
- [ ] **D** **DMARC, watching only:** `_dmarc` with `v=DMARC1; p=none; rua=mailto:<mailbox for reports>`. Use a separate mailbox or a report service; the reports are many files.
- [ ] **D** Set the `SMTP_…` values and `APP_PUBLIC_URL` on the server. Restart the API.
- [ ] **D** Test the confirmation and the new password with Gmail, Outlook and Yahoo. In "Show original": SPF, DKIM and DMARC say **pass**.
- [ ] **D** After at least one clean week: `p=quarantine`, for a small share first if your provider supports it. Then for all.
- [ ] **D** After some more clean weeks: `p=reject`.

What Google and Yahoo ask today:

| Who | Rules |
|---|---|
| Everybody | [Google](https://support.google.com/a/answer/81126): SPF or DKIM, encryption, valid forward and reverse DNS, spam complaints below 0.3%. [Yahoo](https://senders.yahooinc.com/best-practices/): SPF or DKIM, complaints below 0.3% |
| Google: more than 5,000 messages a day. Yahoo: "bulk senders" | Also SPF **and** DKIM **and** DMARC. Marketing mail needs one-click unsubscribe |

We set up all three from the first day. Do not send marketing mail from this address.

## 7. Settings by place

Names only. The developer creates the secrets on the server with `openssl rand -base64 48`, each one different. Templates are in `infrastructure/production/`. `docker-compose.prod.yml` sets `NODE_ENV`, `TRUST_PROXY`, `REDIS_URL` and `DOCUMENT_STORAGE_DIR` itself. When something required is missing, the API names it and does not start.

**On the API server**

| Name | Where the value comes from | Secret |
|---|---|---|
| `NODE_ENV` | `production` | No |
| `DATABASE_URL` | Database, restricted user `gdf_app` | **Yes** |
| `JWT_SECRET` | New, made on the server | **Yes** |
| `PLATFORM_JWT_SECRET` | New, made on the server | **Yes** |
| `MFA_ENCRYPTION_KEY` | New, made on the server. **Keep a copy; losing it locks staff out** | **Yes** |
| `CORS_ORIGINS` | `https://godevsflow.com` | No |
| `APP_PUBLIC_URL` | `https://godevsflow.com` | No |
| `TRUST_PROXY` | `1` | No |
| `REDIS_PASSWORD` | New: `openssl rand -hex 32` | **Yes** |
| `PG_OWNER_PASSWORD`, `GDF_APP_PASSWORD` | New, the same way. Only when the database is on this server | **Yes** |
| `GDF_VERSION` | The commit being released | No |
| `DOCUMENT_STORAGE` | `local` = on this server and in its backup; `s3` = a private bucket. No provider is chosen yet | No |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE` | Storage provider, only with `s3` | No |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Storage provider, for this one bucket only | **Yes** |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Sending service | No |
| `SMTP_USER`, `SMTP_PASS` | Sending service | **Yes** |
| `SMTP_FROM` | `GoDevsFlow <hi@godevsflow.com>` | No |
| `RAZORPAY_KEY_ID` | Razorpay, first test mode, later live | No, but keep it here |
| `RAZORPAY_KEY_SECRET` | Razorpay | **Yes** |
| `RAZORPAY_WEBHOOK_SECRET` | You choose it and enter the same value in Razorpay | **Yes** |
| `RAZORPAY_ALLOW_TEST_KEY` | `0` for customers. Planned by the payment work | No |

**Only while a command runs, never in the running API**

| Name | For | Secret |
|---|---|---|
| `DATABASE_MIGRATE_URL` | Database changes, erasing closed businesses | **Yes** |
| `SETUP_ADMIN_EMAIL`, `SETUP_ADMIN_NAME`, `SETUP_ADMIN_PASSWORD` | First administrator. Better: let the command ask | **Password: yes** |

**Elsewhere**

| Place | Name | Value | Secret |
|---|---|---|---|
| Vercel, Production | `VITE_API_ORIGIN` | `https://api.godevsflow.com` | No |
| Expo, production build | `EXPO_PUBLIC_API_URL` | Already in `apps/mobile/eas.json` | No |
| Server, `ops.env` | `BACKUP_AGE_RECIPIENT` | Public key, made with `age-keygen` **on another computer** | No |
| Server, `ops.env` | `BACKUP_REMOTE`, `BACKUP_KEEP_DAYS`, `BACKUP_PING_URL` | Backup destination, days to keep, monitor | No |
| Server, `ops.env` | `RCLONE_CONFIG_…` | Access to the backup destination | **Yes** |
| Two safe places, **never the server** | Secret key for the backups | Made with the public key. **Without it no backup can be opened** | **Yes** |

**Never put a secret in Vercel under a name that starts with `VITE_`.** Everybody can read those in the website. `SEED_PASSWORD` and `SEED_ALLOW_HOSTS` do not belong on a server.

## 8. Razorpay

- [ ] **O** Open the business account with the company's papers. Razorpay looks at the website and may ask for [pages about contact, prices, terms, privacy and refunds](https://razorpay.com/docs/payments/dashboard/account-settings/business-website-details?preferred-country=IN).
- [ ] **D** Finish in **test mode** first. Test and live have separate keys and separate webhooks. As planned, the server refuses a test key in production unless `RAZORPAY_ALLOW_TEST_KEY=1`. Use a separate test server, or set it back to `0` **before customers can register**: with it, plans start without real money.
- [ ] **D** In Razorpay: Account & Settings → Webhooks → add the address. Planned: `https://api.godevsflow.com/api/v1/webhooks/razorpay`. The payment work was not finished on 24 December, so check it in `apps/api/.env.example`.
- [ ] **D** Enter a long random secret, and the same one on the server. It is not the API key.
- [ ] **D** Choose only the events that the program handles.
- [ ] **O** Give an alert address that people read. Razorpay [repeats for 24 hours and then switches the webhook off](https://razorpay.com/docs/webhooks/best-practices/).
- [ ] **D** Leave the address open to all senders and check the signature. If you limit senders, use [Razorpay's list](https://razorpay.com/docs/security/whitelists/) and keep it up to date.
- [ ] **O** Approve the change to live keys. Make one small real payment and one refund.

## 9. Links that open the phone app

**Not needed for the launch.** The app does not claim website links today.

| File on the website | Needs | Comes from |
|---|---|---|
| `/.well-known/assetlinks.json` | `com.godevsflow.app` and the SHA-256 fingerprint of the signing certificate | Play Console → App signing. **Not the upload key** |
| `/.well-known/apple-app-site-association` | Team ID and `com.godevsflow.app` | Apple Developer account |

- [ ] **D** Put both in `apps/web/public/.well-known/`. Android wants [`application/json`, HTTPS and no redirect](https://developer.android.com/training/app-links/configure-assetlinks). Apple's file has no ending, so add its type in `vercel.json`. Read [Apple's page](https://developer.apple.com/documentation/xcode/supporting-associated-domains) on that day.
- [ ] **D** Add the domain to the app and make a new build. [Details](../domain-migration/MOBILE_IDENTITY_ASSESSMENT.md#links-that-open-the-app).

## 10. Tests

| After | Test | Expected |
|---|---|---|
| 2 | Look the domain up at the registrar | Company, locked, renews by itself |
| 4 | `curl https://api.godevsflow.com/health` | `"status":"ok"` |
| 4 | From another network, try ports 4000, 5432 and 6379 | Closed |
| 5 | `curl -I http://godevsflow.com` | Leads to HTTPS |
| 5 | `curl -I https://www.godevsflow.com/privacy` | Redirect (301 or 308) to `https://godevsflow.com/privacy` |
| 5 | Privacy, terms, contact and account deletion in a private window | All open |
| 5 | Sign in, reload, sign out in Chrome, and in Safari on Mac and iPhone | Stays signed in on reload, ends on sign-out |
| 5 | Upload a file and open it again | Works |
| 5 | Kitchen screen on two devices | Both change at once |
| 6 | Mail in both directions, and from the product | Arrives in the inbox, three times "pass" |
| 8 | Test payment: paid, failed, the same message twice, a wrong signature | One activation, no access without payment |
| 8 | Close the browser right after paying | The plan still becomes active |
| All | Stop the API for a minute | An alert reaches the named person |
| All | Restore a backup on another machine | Every table matches |

## 11. If something goes wrong

| Problem | Do this |
|---|---|
| Wrong DNS record | Put the old value back from the saved copy. Wait for the TTL |
| Website | Vercel → Deployments → promote the previous one |
| API | Start the previous image |
| Nobody can sign in | Check `CORS_ORIGINS` and `VITE_API_ORIGIN` for the exact address, without a slash at the end |
| Certificate | Port 80 open? DNS right? CAA record? Then `sudo certbot renew` |
| Email in spam | DMARC back to `p=none`. Read the reports. Look for a second SPF record |
| Payments | Switch off online payment, **leave the webhook on**, compare with Razorpay |
| A secret was seen by others | Make a new one at once. [What each change means](DOMAIN_AND_PRODUCTION_READINESS.md#secrets) |
| No access to the registrar | Use the recovery codes or the second person. Then the registrar's support, with the invoice and company papers |

[All ways back](DOMAIN_AND_PRODUCTION_READINESS.md#going-back).

## 12. Who does what

| Task | Person | Substitute |
|---|---|---|
| Registrar and renewal | Owner | To be named |
| DNS changes | To be named | To be named |
| Server, updates, certificate | To be named | To be named |
| Backup check and restore test | To be named | To be named |
| Alerts, day and night | To be named | To be named |
| Reading `hi@godevsflow.com` | To be named | To be named |
| Razorpay account and refunds | Owner | To be named |
| Weekly erasing of closed businesses | To be named | To be named |
