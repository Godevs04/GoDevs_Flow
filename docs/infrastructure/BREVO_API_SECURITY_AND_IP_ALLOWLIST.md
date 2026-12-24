# Brevo key and IP addresses

For the owner. Checked on 24 December 2026.

## In short

1. **Switch Brevo's automatic IP blocking off.** Otherwise it may switch itself on after about 30 days and stop your emails.
2. **Do not add any IP address by hand**, above all not that of your own computer.
3. The key belongs only on Render. Not on Vercel, not in the phone app.

## Why an allowlist does not work today

An allowlist needs an address that belongs to you and does not change. Render does not offer this for free:

| Fact | Source |
|---|---|
| Outgoing addresses are shared by all services in the region | [Render: outbound IPs](https://render.com/docs/outbound-ip-addresses) |
| Own addresses need a Pro workspace and cost $100 a month for each set | [Render: dedicated IPs](https://render.com/docs/dedicated-ips), [prices](https://render.com/pricing) |

Allowing Render's shared ranges would let every other Render customer in Singapore through as well, and Render can change them. That gives little safety and can stop your mail at any time.

Neither the addresses of Vercel nor those of Neon have anything to do with this: they never talk to Brevo.

## What Brevo does by itself

Brevo's help describes two phases for API keys ([article](https://help.brevo.com/hc/en-us/articles/5740111683858-Authorize-and-block-IP-addresses-for-API-and-SMTP-security), read through a search engine because the page refuses automatic reading):

1. **Learning.** Brevo notes the addresses that use the key. Nothing is blocked.
2. **Blocking.** If no new address appears for 30 days, Brevo starts to block unknown ones by itself, and sends you an email about each.

With Render's changing addresses, the second phase can stop password and payment emails suddenly, weeks after everything worked. In the staff console this shows under Email as "The mail service refused our key, or this server's IP address".

**What to do:** Brevo → Settings → Security → Authorized IPs → row for API keys → **Deactivate**. Look again after the first month. Brevo's pages differ in their wording, so check what your account shows.

For the same reason the key was **not** tried out from this computer: its address would have been learned as a trusted one.

## What protects the key instead

| Protection | State |
|---|---|
| The key is only in the API's settings. The website and the phone app do not contain it | ✅ checked in the code |
| It is in no file of the repository. `.env.prod` is ignored by git | ✅ checked |
| It is never logged. Brevo's own error texts are not logged either: they can name addresses | ✅ tested |
| It is sent only to `api.brevo.com`, encrypted, and follows no redirect | ✅ tested |
| An SMTP key in the wrong place stops the start with a clear message, without showing the key | ✅ tested |
| Nobody can use our API to write to a freely chosen address, except for the first message to a newly entered one, which is limited | ✅ see the [security review](STORAGE_AND_EMAIL_SECURITY_REVIEW.md) |

## What the owner should set in Brevo

| Setting | Value |
|---|---|
| Rights of the key | **Restricted**: transactional email only, everything else "None". Sending needs the level "All" there; "Read" cannot send ([Brevo](https://help.brevo.com/hc/en-us/articles/40158277171474-About-API-key-permissions)) |
| One key for one server | Name it `godevsflow-render`. Make another for AWS later |
| Sign-in to Brevo | Two-step sign-in on |
| Expiry | A date only if you put a reminder in your calendar. An expired key stops all emails |

**If the key may have been seen by others:** make a new one in Brevo, put it on Render, send a test from the console, then delete the old one.

## Later, on AWS

An EC2 server with an Elastic IP has its own fixed address. Then an allowlist makes sense:

1. Read the server's outgoing address **on the server**.
2. Enter this one address in Brevo.
3. Send a test from the console.
4. Only then switch blocking on, and remove the old addresses.

If a second server or a NAT gateway is added, enter its address first.
