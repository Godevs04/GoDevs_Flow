# Who starts a deployment: Vercel and Render

State of 31 December 2026. Checked from outside; nobody but the owner can see the settings pages.

## What happens today

**Every merge into `main` publishes the website and the server by itself.** Seen on 27 December 2026 at the merges of requests 12, 13, 14 and 15:
after each, the server started again within about two minutes, without anybody pressing a button.

| | What the files say | What really happens |
|---|---|---|
| Render (server) | [render.yaml](../../render.yaml): `autoDeployTrigger: "off"` | It deploys by itself. So the live service does not follow this line; its own setting in the dashboard counts |
| Vercel (website) | [vercel.json](../../apps/web/vercel.json) says nothing about it | It deploys by itself, which is Vercel's normal behaviour |

## What happens when the database step was forgotten

The server compares the database with what it needs before it does anything else. In production it stops when a table, a column or a list value is missing, and names it in the log.
Render's pages say that a release that does not start or does not pass its health check is cancelled, and that the last successful version goes on
([deploys](https://render.com/docs/deploys), [health checks](https://render.com/docs/health-checks)). Not tried on the live service. The pages do not say which version starts when a sleeping free server wakes up.

**The website is not held back by this.** Vercel would publish it while the old server goes on. So the order below stays: database first.

## How the owner switches it off

Do both, or neither: a new website with an old server, or the other way round, can show errors.

**Render** ([its page on deploys](https://render.com/docs/deploys))
1. Dashboard → the API service → **Settings** → **Auto-Deploy** → **Off**.
2. Later, publish with **Manual Deploy** → **Deploy latest commit**.

Good to know: "After CI Checks Pass" is a middle way. It waits for GitHub's checks, but still publishes without asking.
For environment settings, "Save only" does not restart the server; the new values count only after the next deployment.

**Vercel** ([its page on promoting](https://vercel.com/docs/deployments/promoting-a-deployment))
1. Dashboard → the project → **Settings** → **Environments** → **Production** → **Branch Tracking** → switch off **Auto-assign Custom Production Domains**.
2. A merge is then built but not shown to visitors. Publish with **Deployments** → **…** next to the build → **Promote**.

Vercel's page does not say whether the free plan has this switch. If it is missing, `"git": { "deploymentEnabled": { "main": false } }` in `vercel.json`
is the other way ([described here](https://vercel.com/docs/project-configuration/git-configuration)). That is a change in the program and needs a merge;
the page does not say whether that very merge is still published. Not done.

## The order of a release afterwards

1. Merge, and wait until the checks on `main` are green.
2. Database change on live, if there is one: backup, check, migration. Each with the owner's yes.
3. Server on Render, then look at `/readyz`.
4. Website on Vercel.
5. The checks after a release.

To test the switches: merge something harmless and see that neither the website nor the server changes. **Not done yet.**
