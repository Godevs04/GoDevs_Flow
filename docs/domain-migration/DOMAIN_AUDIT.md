# Domain audit

State before the move from `godevsflow.in` to **`godevsflow.com`**, 24 December 2026. The product name stays GoDevsFlow.

## Result

- **`godevsflow.com` is not registered.** The .com registry has no record of it, and there is no DNS. Anyone can still buy it.
- `godevsflow.in` has no DNS either, and was unregistered when checked on 23 December 2026. It was never in use: no website, mailbox, links, app or search ranking depend on it.
- Nothing is deployed and no app was ever uploaded, so this is a change of configuration, not of a running service.
- 57 lines in 35 files mention the old identity. 23 of them are the app identifier, which is a separate decision ([Mobile identity](MOBILE_IDENTITY_ASSESSMENT.md)).
- No stored record contains the old domain. All 1,091 text and JSON columns of the local database were searched.

## What was inspected

| Area | Finding |
|---|---|
| Website | Support email in three places, no canonical address, no `robots.txt` or sitemap |
| Web app | API address comes from `VITE_API_ORIGIN` at build time. No fixed domain, only a comment |
| API | Allowed websites from `CORS_ORIGINS`, links in messages from `APP_PUBLIC_URL`. One message had the support email written in |
| Sign-in cookie | No domain set, so it belongs to the API's own address. `HttpOnly`, `SameSite=Strict`, `Secure` in production |
| Live updates | Same address and same allowed websites as the API |
| Phone | Production API address in `eas.json`, website address in `env.ts` |
| Nginx | One file for the old API address |
| Docker, CI | No reference |
| Vercel | No reference; `www` was not redirected |
| Email texts | Built from the notification itself. No template holds an address |
| Seed data | Demo addresses end in `.demo`. No reference |
| Payments, outside sign-in, push, analytics, error tracking | Not connected, so no callback exists |
| Documents | 15 files describe the old address as the plan |
| PDF files in `docs/pdf` | Made from documents that do not mention the domain |

## Functions that do not exist yet

The brief lists links for password reset, email verification and invitations. **The product sends none of these.** An administrator creates users with a first password. When such links are built they must use `APP_PUBLIC_URL`.
