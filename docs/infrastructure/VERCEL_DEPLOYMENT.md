# Website on Vercel

For the person who sets up the hosting. Prepared on 24 December 2026. **The website is online since the same day. It cannot sign anybody in until the API is online too.**

## Current status

| Part | State |
|---|---|
| Settings file `apps/web/vercel.json` | Ready: page addresses, cache and security headers. The `www` redirect belongs to Vercel's domain page, see [Domain](#domain) |
| Build | Passes on Vercel |
| Vercel account and project | Exist: project `web-go-devs-flow`, connected to the repository. **Every change of `main` is published at once** |
| Domain `godevsflow.com` | Registered on 24 December 2026 and connected, with `www`. `api.godevsflow.com` does not exist yet |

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

**Set `VITE_API_ORIGIN` before the first deployment.** Vercel's first deployment is always a production one, and the build stops on purpose when this address is missing. Without the domain, its value is the website's own address, see [below](#without-a-domain).

It is the only variable of the website. **Everything whose name starts with `VITE_` can be read by every visitor**, so never put a secret there. No secret of the API belongs in Vercel.

### Previews

A preview shows the public pages. **Signing in does not work there, and that is right:**

- The sign-in cookie is only sent between addresses of the same domain. `something.vercel.app` and `api.godevsflow.com` are different ones.
- The API accepts only `https://godevsflow.com` (`CORS_ORIGINS`). Do not add preview addresses: any preview could then work with real customer data.

Leave `VITE_API_ORIGIN` empty for previews. Keep Vercel's protection of previews on, which is the standard setting.

### Without a domain

**Not needed any more, because the domain is connected.** Kept in case it is wanted for another test address. The browser talks only to Vercel, and Vercel passes `/api` on to Render. Website and API then share one address, which the sign-in needs.

1. Deploy the API first and note its exact address on Render.
2. In `apps/web/vercel.json`, add as the **first** entry of `rewrites`:

   ```json
   { "source": "/api/:path*", "destination": "https://<service>.onrender.com/api/:path*" }
   ```

   and to `headers`:

   ```json
   { "source": "/api/:path*", "headers": [{ "key": "x-vercel-enable-rewrite-caching", "value": "0" }] }
   ```

3. In Vercel, Production: `VITE_API_ORIGIN` = `https://<project>.vercel.app`.
4. In Render: `CORS_ORIGINS` and `APP_PUBLIC_URL` = the same address.

**Never enter a guessed address in step 2.** If the name on Render belongs to somebody else, they receive every sign-in. That is why the file does not contain it yet.

The second part of step 2 stops Vercel from [keeping copies of answers](https://vercel.com/docs/routing/rewrites), which it does by default in new projects. The API also marks its answers as private.

Rehearsed on this computer with a stand-in for Vercel. **Not stated by Vercel, so to be tested there:** how long it waits for a starting server, and whether it passes live updates on. Take the lines out again when the domain is in use.

### Who may deploy

- On the free plan, [only commits by the owner of the Vercel account are published](https://vercel.com/docs/git/vercel-for-github), and only the owner of a personal repository can connect it.
- The repository belongs to one GitHub user, and most commits are written by another. So the **repository's owner** opens the Vercel account and merges into `main` on GitHub's website. We expect that merge to count as their commit; the first deployment will show it.
- Turn off deployments for every other branch, to save the allowance.

### Domain

1. Add `godevsflow.com` and `www.godevsflow.com` to the project.
2. Enter the records that Vercel shows for this project: an A record for the main address and a CNAME for `www`.
3. In Vercel → Domains, make `godevsflow.com` the main address and let `www.godevsflow.com` redirect to it. Vercel suggests the opposite.
4. Vercel makes and renews the certificates.

**Set the redirect in one place only.** On 24 December 2026 Vercel sent the plain address to `www` while `vercel.json` sent `www` back, and every page except the homepage went round in circles. The redirect was therefore taken out of `vercel.json`.

## External dependencies

A Vercel account, the GitHub repository (private), the domain, and the API at its final address.

## Cost considerations

- **Now:** the free plan, for development and internal tests only.
- **Before the first customer, also for a free trial:** Vercel's free plan is for [non-commercial use only](https://vercel.com/terms). Then Pro, with the owner's approval: [20 US dollars for each member and month](https://vercel.com/pricing) when checked on 24 December 2026.
- On Pro, set a spending limit. Or serve the same files with `apps/web/Dockerfile` on a server of our own.

## Security concerns

- Two-step sign-in for the Vercel account, and as few members as possible.
- The content security policy is binding. It names `api.godevsflow.com` and Razorpay. A new outside service has to be added in `apps/web/vercel.json`, or browsers refuse it.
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
