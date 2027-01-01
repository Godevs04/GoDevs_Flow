# Errors: a service that reports them, and reading the server's log

31 December 2026. **Nothing is set up. The choice and the account need the owner.**

## Recommendation: Sentry, free plan, stored in the EU

Today an error stands only in Render's log, and nobody is told. The customer finds it first.

| | Sentry Developer | GlitchTip | Better Stack |
|---|---|---|---|
| Price | Free | Free | Free |
| Errors a month | 5,000 | 1,000, then it drops them | 100,000 |
| Kept for | 30 days | 30 days | – |
| People | 1 | – | – |
| Mail when something breaks | Yes | Yes | Yes |
| Place | EU can be chosen, once | EU can be chosen | – |
| Business use | Page says "solo devs working on small projects"; it does not forbid business use | – | "Personal projects": **not for us** |

"–" means not checked or not stated on the page. Sentry fits best, and GlitchTip understands the same program part. So a later move means a new address, not new work.

Pages: [Sentry prices](https://sentry.io/pricing/), [Sentry places](https://docs.sentry.io/organization/data-storage-location/), [Sentry data removal](https://docs.sentry.io/security-legal-pii/scrubbing/server-side-scrubbing/), [GlitchTip](https://glitchtip.com/pricing), [Better Stack](https://betterstack.com/pricing).

**Not stated on Sentry's pages:** what happens when the 5,000 are used up. Do not enter a card.

### What it would receive

| Sent | Never sent |
|---|---|
| Kind of error, place in the program, version, time, request number | Names, phone numbers, addresses, GSTINs |
| Which part: server, website, phone | Amounts, bills, content of forms |
| | Passwords, cookies, keys, IP addresses |

We remove these ourselves before sending, and switch on the service's own removal as well. The privacy page must then name the service.

### Steps

1. **Owner:** approve the service. Make the account at sentry.io with place **EU** (it cannot be changed later), no card.
2. **Owner:** in Settings → Security & Privacy, switch on "Prevent Storing of IP Addresses".
3. **We:** a small change with tests that prove the right column of the table. Its own merge request and approval. Without an address in the settings, the program sends nothing.
4. **Owner:** enter the address (DSN) in Render and Vercel. Phone: with the next build.
5. **Together:** cause one harmless error and see that the mail comes.

The free plan also has one watch for a timed job. It can report a night without a backup.

## Reading Render's log

**Done on 31 December 2026** for the time since 28 December, 00:05: [result](../releases/PHASE_ZERO_ACCEPTANCE_REPORT.md#5-renders-log). The free plan keeps about seven days, so repeat it every week until an error service is there.

**Render is connected to Claude** since 31 December, for this project on the owner's computer. We read only. The connection could also start deployments and change environment settings; we do not use that. To end it: `claude mcp logout render`.

**By hand:** Render → the API service → **Logs** → set the time to begin on 28 December 2026, 00:05 → search each term:

| Search for | Means | Expected |
|---|---|---|
| `unhandled error` | A request failed on our side, the user saw "Something went wrong" | None |
| `tenant isolation violation` | A request tried to cross businesses and was stopped | **None. Tell us at once** |
| `failed to start` | A start that broke off | None |
| `"level":50` and `"level":60` | Every error and every serious error | Only the ones above |
| `"statusCode":5` | Answers 500 to 599 | None, or single ones during a new release |
| `online payment` | Whether payment is on, off, or on a test key | See the text of the line |
| `GoDevsFlow API listening` | Each start of the server | One for each deployment. A monitor keeps the server awake |

Send us the lines found. Cover names and phone numbers first.
