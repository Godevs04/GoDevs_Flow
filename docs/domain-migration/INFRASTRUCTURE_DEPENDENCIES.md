# Infrastructure

Nothing here is set up. All of it needs the owner's accounts.

## DNS records

| Name | Type | Value | For |
|---|---|---|---|
| `godevsflow.com` | A, or what Vercel shows | Shown by Vercel when the domain is added | Website |
| `www` | CNAME | Shown by Vercel | Redirect to the main address |
| `api` | A | Fixed IPv4 address of the API machine | API |
| `api` | AAAA | IPv6 address, only if the machine has one and Nginx listens on it | API |
| `godevsflow.com` | MX | From the mailbox provider | Receiving email |
| `godevsflow.com` | TXT | One SPF record, from the providers | Email |
| Provider's selector | TXT or CNAME | DKIM key from the provider | Email |
| `_dmarc` | TXT | See [email](EMAIL_AND_DELIVERABILITY_PLAN.md) | Email |
| `godevsflow.com` | CAA (recommended) | The certificate authorities Vercel and Certbot use | Certificates |

Do not add a record for the database or Redis. They stay private.

## Certificates and redirects

- **Website:** Vercel issues and renews the certificate and sends HTTP to HTTPS. `vercel.json` sends `www` to the main address with a 301.
- **API:** `infrastructure/nginx/api.godevsflow.com.conf`, then `sudo certbot --nginx -d api.godevsflow.com`. Certbot adds HTTPS, the redirect and renewal. Test renewal with `sudo certbot renew --dry-run`.
- Open only ports 22, 80 and 443.

## Server values

| Where | Variable | Value |
|---|---|---|
| API | `CORS_ORIGINS` | `https://godevsflow.com` |
| API | `APP_PUBLIC_URL` | `https://godevsflow.com` |
| API | `SMTP_FROM` | `GoDevsFlow <hi@godevsflow.com>`, once the mailbox works |
| API | `TRUST_PROXY` | `1` |
| Vercel | `VITE_API_ORIGIN` | `https://api.godevsflow.com` |

The rest, secrets included, is in [the hosting guide](../release/18-HOSTING.md). Never put secrets in Git.

## Old domain

`godevsflow.in` was never used, so no redirect is needed and no search ranking is lost. Buying it as protection is the owner's choice. If it is bought: add it and its `www` in Vercel as redirects to `godevsflow.com`, permanent and keeping the path. Do not redirect an API address.

## Other services

| Service | State in the product | To do with the new domain |
|---|---|---|
| Razorpay | Refuses to run; the payment and webhook steps are not built | Give the new website address when applying. The webhook will be under `https://api.godevsflow.com`, with its signature checked |
| Google and Apple sign-in | Not used | Nothing |
| Google Play | No app created | Privacy, deletion and support addresses in the listing |
| App Store Connect | No app record | The same |
| Expo | Production address is in `eas.json` | Remove an `EXPO_PUBLIC_API_URL` with the old address, if one was set in the project |
| WhatsApp (Meta) | Built, not set up | Website and business email in Meta's settings |
| Email sending | Built, not set up | [Email plan](EMAIL_AND_DELIVERABILITY_PLAN.md) |
| File storage | Private, links come from the API | Nothing |
| Push, error tracking, analytics | Not connected | Nothing |
| Uptime monitoring | None | Watch `https://api.godevsflow.com/health` and the website |
| Search Console | None | Verify the domain and submit `https://godevsflow.com/sitemap.xml` after launch |
