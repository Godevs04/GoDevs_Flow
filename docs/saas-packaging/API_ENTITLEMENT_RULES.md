# Public API

State: **released for sale on 25 December 2026, in no published plan yet.** Only businesses with Enterprise or an exception have it. Address: `/api/public/v1`, separate from the apps' own `/api/v1`: a key does not work there, and a session does not work here.

| Rule | How |
|---|---|
| Who | Businesses with `api.public_access`. Checked on every request, so a move to a smaller plan stops keys at once |
| Keys | Made by the owner only. Shown once; only a hash is stored |
| Rights | Chosen per key, and never more than its creator has. Optionally limited to branches |
| End | Revoked, replaced (the old key works 24 more hours), expired, or its creator leaves |
| Speed | 120 requests a minute per key (`PUBLIC_API_RATE_LIMIT`) |
| Month | `api.calls`, refused above the amount. Requests refused for speed do not count |
| Log | 30 days: time, key, address, answer, duration. Never contents or keys |
| Costs | Purchase prices, margins and notes are never sent |

What can be read: customers, items, stock, bills, payments. What can be written: customers, including the fields a business has added itself (sent as `custom`, checked as in the app, not returned). Creating bills is left out on purpose: it needs a decision on cash shifts, stock and MRP for sales made elsewhere.

## Webhooks

- Signed with a secret of the address: `GDF-Signature: t=…,v1=…` (HMAC-SHA256 of time and body).
- Seven tries over about 21 hours. After five messages given up in a row the address is switched off and shown as such.
- Every message can be seen for 30 days and sent again by hand.
- Only public `https` addresses on port 443. Addresses inside a private network are refused when saved and again when sending; redirects are not followed.

**Known limit:** if the server stops in the moment between saving a bill and queueing its message, that message is lost. Systems that must not miss anything should also read the list with `updatedSince`.

The in-product guide (Settings, API and webhooks, How to use it) shows all addresses with examples.
