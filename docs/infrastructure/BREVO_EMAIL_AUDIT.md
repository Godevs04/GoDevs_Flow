# Email through Brevo: audit

For the owner and the developers of GoDevsFlow. Checked on 24 December 2026 in the code of the branch `phase-6/launch`. **No real email has been sent yet**; everything below was tested against a stand-in for Brevo.

## The most important point first

**Brevo's records are in the domain since 24 December 2026:** the Brevo code, both DKIM keys, and `mail.godevsflow.com` for the links. They are necessary, because `godevsflow.com` publishes the rule `v=DMARC1; p=reject`: "refuse mail in our name that is not signed for us". Do not remove them. That Brevo itself shows the domain and the sender as confirmed can only be seen in the account.

## How it works now

| Part | Where |
|---|---|
| Sending through Brevo's API over HTTPS (`BREVO_API_KEY`) | `apps/api/src/modules/customization/delivery.adapters.ts` |
| Any SMTP server instead, for example on AWS later | The same file; used when `BREVO_API_KEY` is empty and `SMTP_HOST` is set |
| Texts of all our emails | `apps/api/src/modules/platform/mail-templates.ts` |
| Look of all emails, and their plain-text form | `apps/api/src/modules/customization/mail-layout.ts` |
| Banner at the top of all emails. It is loaded from the website, so publish the website before the API | `apps/web/public/brand/email-banner-900x180.jpg` |
| Central service: queue, retries, record, "once per event" | `apps/api/src/modules/platform/system-mail.ts` |
| Trial reminders | `apps/api/src/modules/platform/customer-mail.ts` |
| Results for our team | Staff console → **Email**, with **Send me a test** |

The API is used instead of SMTP because the owner chose it, and because Render's free plan blocks the mail ports 25, 465 and 587. HTTPS is not affected.

- **Sender:** `SMTP_FROM`, name GoDevsFlow, address `hi@godevsflow.com`.
- **Reply-To:** the sender, or `SMTP_REPLY_TO` if set.
- Both forms, HTML and plain text, are sent. Brevo's guide says one body type per request, its reference lists both fields and forbids nothing. **The first real test must confirm that Brevo accepts both.**

## The twelve kinds that were asked for

| # | Kind | State | When |
|---|---|---|---|
| 1 | Address confirmation | Was there, now with the common look | After registering; on request, 3 an hour. Link: 3 days, once |
| 2 | One-time code (OTP) by email | **Not built, on purpose** | No part of the product asks for one. Customers use links, our staff an authenticator app. A new way to sign in is a product decision |
| 3 | New password | Was there | On request, 3 an hour. Link: 1 hour, once |
| 4 | Welcome | **New** | Once the owner has confirmed the address |
| 5 | Trial begins | **New**, part of the welcome | The same message names the plan and the last day |
| 6 | Trial ends | **New** | 3 days before, 1 day before, and at the end. Once each, to confirmed addresses |
| 7 | Subscription active | **New** | When a plan starts or changes |
| 8 | Payment received | Was there | Once for each invoice |
| 9 | Payment failed | Was there | 15 minutes after the last failure, if it was not paid otherwise |
| 10 | Support | Was there | An answer, a call. The team hears about new requests |
| 11 | Security | Password change was there; **new:** sign-in paused after five wrong passwords | At most once a day, to a confirmed address |
| 12 | Account | **New:** renewal invoice, overdue, suspended, ended, closure asked for and cancelled | Once for each event |

Also there: unused payment and refund.

The renewal messages matter most of the new ones: customers pay each period themselves, and until now nothing outside the app told them that an invoice was open.

## What happens when something goes wrong

| Case | What the product does |
|---|---|
| Brevo is away, slow (15 s) or too busy | 5 tries with growing pauses, about 4 minutes in all |
| The answer got lost after Brevo took the mail | The next try carries the same id (`idempotencyKey`), so Brevo does not send it twice. It remembers the id for 30 minutes |
| Wrong key, blocked IP address, used-up allowance, unconfirmed domain | One try, recorded as **Failed**, error in the server's log |
| The address does not exist | One try, recorded as **Refused**, never again |
| Razorpay reports the same payment many times | One email: the event has a name that can be used once |
| Sending fails | The payment or registration is not affected. Mail is sent after it is saved |
| The server stops before sending | Recorded as failed ("lost") after an hour. A lost link is not sent again by itself, because its text is never stored: the person asks for a new one |
| Three failures in an hour | One alarm line in the log: `mail_failing` |

## What is recorded

New table `system_mails`: kind of message, business and user it was about (ids only), result, number of tries, kind of failure, Brevo's message id, times, and a fingerprint of the address made with the server's key, to count mails to one address. **Not** recorded: the address itself, the text, any link, the key. Records are deleted after 90 days.

"Handed over" means that Brevo took the message. Whether it arrived, came back or was marked as spam is shown in Brevo under Transactional → Logs. Bringing that back into the product needs Brevo's webhooks; not built, see [open points](#open-points).

## Allowance and cost

| Fact | Source |
|---|---|
| Free plan: 300 emails a day, unused ones do not carry over, no time limit | [Brevo Help](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan), read through a search engine: the page refuses automatic reading |
| Above 300, up to 1,000 wait in Brevo's queue; further ones are not delivered | The same |
| No payment card needed | [Brevo](https://www.brevo.com/features/email-api/), the same way |
| API: 1,000 requests a second | [Brevo API limits](https://developers.brevo.com/docs/api-limits) |

All businesses share the 300. Alerts that businesses set up for their own staff could use them up, and then nobody could choose a new password. `MAIL_DAILY_LIMIT=300` prevents this: alerts stop at 200 in 24 hours, and the rest stays for our own messages. They are then shown to the business as not sent, with the reason.

### So that strangers cannot misuse it

| Limit in 24 hours | Value |
|---|---|
| Mails to one address that nobody has confirmed | 10 |
| All mails to addresses that nobody has confirmed | A third of `MAIL_DAILY_LIMIT` (100) |
| Alerts of one business to its staff | A sixth (50), and only to staff who confirmed their address |
| Hints to our support mailbox about one business | 30 |
| New businesses from one internet address | 10 an hour (`REGISTER_RATE_LIMIT`) |

Mails to confirmed people and mails about payments are never held back by these. What was held back is in the console under Email.

**What changes for businesses:** staff get alerts by email only after they have confirmed their address. The app asks them as soon as the first alert was held back.

Nothing is upgraded automatically. **A real launch will outgrow 300 a day**; the console shows the number.

## Domain steps for the owner

The exact values are only shown in your Brevo account. None are written here, because made-up ones would break the mail.

| # | Step | Where |
|---|---|---|
| 1 | Add the domain `godevsflow.com` | Brevo → Settings → Senders, domains & dedicated IPs → Domains |
| 2 | Copy the **Brevo code** (TXT) into the DNS | Cloudflare → DNS, "DNS only" |
| 3 | Copy the **DKIM** records (one TXT or two CNAME) | The same |
| 4 | **DMARC:** you have one already. Do not add a second. If Brevo asks for its own, only add its `rua=` part to yours. Keep `p=reject` | The same |
| 5 | **SPF:** leave `v=spf1 include:zohomail.in ~all` as it is. Brevo needs no SPF entry unless you rent an own IP address | – |
| 6 | Leave the MX records alone. Zoho keeps receiving your mail | – |
| 7 | Press **Authenticate** in Brevo and wait until all are green. This can take up to 48 hours | Brevo |
| 8 | Add the sender GoDevsFlow, `hi@godevsflow.com`, and confirm it | Brevo → Senders |

**Return path:** on shared IP addresses Brevo uses its own domain for returned mail. DMARC then passes through DKIM, which is why step 3 decides everything.

State on 24 December 2026, read from the public DNS: SPF for Zoho ✅, Zoho DKIM ✅, DMARC `p=reject` ✅, Brevo code ❌, Brevo DKIM ❌.

## First real test

Only after the domain is green and the API runs on Render:

1. Staff console → Email → **Send me a test**. It goes only to your own staff address.
2. The list shows "Handed over". If not, it names the reason.
3. In Gmail open the message → "Show original": SPF or DKIM, and DMARC must say PASS.
4. Register a test business with an address of your own, then ask for a new password.

## Open points

| Point | Whose |
|---|---|
| Domain and sender in Brevo, steps above | Owner |
| Automatic IP blocking in Brevo must be off, see [the IP document](BREVO_API_SECURITY_AND_IP_ALLOWLIST.md) | Owner |
| Brevo rewrites links to count clicks. The help pages offer only to make this anonymous; switching it off is described for Enterprise customers. Links for a new password therefore pass through Brevo. They work once and for one hour | Owner: Settings → Automations → Transactional emails → Tracking → anonymous |
| How long Brevo keeps the texts of messages could not be confirmed | Owner: look in the account |
| Returned mail and spam reports are not brought back into the product | Later |
| A business that never confirmed its address gets no trial reminder by email; the app shows it | By design |
