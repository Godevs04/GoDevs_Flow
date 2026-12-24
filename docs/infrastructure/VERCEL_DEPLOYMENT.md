# Website on Vercel

For the person who sets up the hosting. Prepared on 24 December 2026. **Nothing has been deployed.**

## Current status

| Part | State |
|---|---|
| Settings file `apps/web/vercel.json` | Ready: page addresses, `www` redirect, cache and security headers |
| Build | Passes on a Mac. Never run on Vercel |
| Vercel account and project | Do not exist |
| Domain `godevsflow.com` | Not registered when last checked, on 24 December 2026 |

The website is a set of finished files (Vite). It needs no server of its own. A page that is missing in `vercel.json` shows Vercel's "not found", and a test compares the file with the pages of the website.

## Configuration required

| Setting | Value |
|---|---|
| Root directory | `apps/web` |
| Files outside the root directory | Included (the website uses `packages/shared`) |
| Framework, output folder | Vite, `dist`, both from `vercel.json` |
| Build command | `pnpm build` |
| Node.js | 22 |
| Production branch | `main` |
| `VITE_API_ORIGIN`, **Production only** | `https://api.godevsflow.com` |

**Set `VITE_API_ORIGIN` before the first deployment.** Vercel's first deployment is always a production one, and the build stops on purpose when this address is missing.

It is the only variable of the website. **Everything whose name starts with `VITE_` can be read by every visitor**, so never put a secret there. No secret of the API belongs in Vercel.

### Previews

A preview shows the public pages. **Signing in does not work there, and that is right:**

- The sign-in cookie is only sent between addresses of the same domain. `something.vercel.app` and `api.godevsflow.com` are different ones.
- The API accepts only `https://godevsflow.com` (`CORS_ORIGINS`). Do not add preview addresses: any preview could then work with real customer data.

Leave `VITE_API_ORIGIN` empty for previews. Keep Vercel's protection of previews on, which is the standard setting.

### Domain

1. Add `godevsflow.com` and `www.godevsflow.com` to the project.
2. Enter the records that Vercel shows for this project: an A record for the main address and a CNAME for `www`.
3. Vercel makes and renews the certificates. `vercel.json` sends `www` to the main address.

## External dependencies

A Vercel account, the GitHub repository (private), the domain, and the API at its final address.

## Cost considerations

- Vercel's free plan is for [non-commercial use only](https://vercel.com/terms). GoDevsFlow is commercial, so plan for Pro: [20 US dollars for each member and month](https://vercel.com/pricing) when checked on 24 December 2026.
- Set a spending limit in Vercel.

## Security concerns

- Two-step sign-in for the Vercel account, and as few members as possible.
- The content security policy only reports for now. It names `api.godevsflow.com` and Razorpay. Make it binding after a week without reports.
- Every push to the production branch goes live by default. Turn automatic production deployments off, or protect `main`, so that a person decides.

## Test requirements

1. Every public page opens directly by its address, and also after a reload.
2. `www` leads to the main address, and `http` to `https`.
3. Sign in, reload, stay signed in; also in Safari on a Mac and an iPhone.
4. Upload and download a file.
5. Two browsers show the same kitchen or stock change without a reload (live updates).
6. A preview shows no customer data and cannot sign in.

## Migration considerations

- The website can stay on Vercel after the move to AWS. Only the DNS record of `api` changes.
- Nothing in the code is tied to Vercel except `vercel.json` and one check in `vite.config.ts`. `apps/web/Dockerfile` with Nginx serves the same files anywhere else.
