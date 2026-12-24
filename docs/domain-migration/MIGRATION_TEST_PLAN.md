# Tests of the move

## Run on this computer, 24 December 2026

| Area | Check | Result |
|---|---|---|
| All suites | API 501 passed, 2 skipped; shared 106; web 26; phone 133; types and lint | Passed |
| Website | 44 browser tests: public pages, sign-up, sign-in, legal pages, support address, canonical address, `robots.txt`, sitemap | Passed |
| API in production mode | Starts with the new address; refuses to start with `CORS_ORIGINS=*` | Passed |
| Allowed websites | Only `https://godevsflow.com`. The old domain, `www` and a foreign site get nothing | Passed |
| Session | Sign-in, refresh, sign-out; a signed-out session cannot be refreshed. Cookie: `HttpOnly`, `Secure`, `SameSite=Strict`, no domain | Passed |
| Phone | The production settings resolve to `https://api.godevsflow.com`; identifiers unchanged | Passed |

## Not run

| Check | Why |
|---|---|
| Nginx file | Nginx is not installed here. Run `sudo nginx -t` on the server |
| Vercel's `www` redirect | Only Vercel executes it |
| Live updates and uploads through Nginx | Needs the server. Both pass without it in the suites |
| Password reset, email verification, invitation links, OAuth, payment webhooks, push | These do not exist |

## After the domain is live

| # | Check | Expected |
|---|---|---|
| 1 | `dig +short godevsflow.com www.godevsflow.com api.godevsflow.com` | The addresses from the DNS table |
| 2 | `curl -I http://godevsflow.com` | Redirect to HTTPS |
| 3 | `curl -I https://www.godevsflow.com/privacy` | Redirect (301 or 308) to `https://godevsflow.com/privacy` |
| 4 | `curl https://api.godevsflow.com/health` | `"status":"ok"` |
| 5 | Sign in, reload, sign out in a browser | Stays signed in on reload, ends on sign-out |
| 6 | Upload a bill picture; open the kitchen screen on two devices | The file opens; both update |
| 7 | Phone build for internal testing: sign in on Android and iPhone | Works |
| 8 | Send and receive with `hi@godevsflow.com`; read the headers | SPF, DKIM and DMARC pass |
| 9 | From outside, try ports 5432, 6379 and 4000 | Closed |
| 10 | Register `https://godevsflow.com/sitemap.xml` in Search Console | Accepted |
